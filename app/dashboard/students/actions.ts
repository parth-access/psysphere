"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { enrollments } from "@/db/schema/core/enrollments";
import { profiles } from "@/db/schema/core/profiles";
import { studentProfiles } from "@/db/schema/core/studentProfiles";
import { formatDay } from "@/lib/ids";
import { requireRole } from "@/server/authorization/requireRole";
import { UserError } from "@/server/errors";
import { fields, formResult, type FormState } from "@/server/formResult";
import { addPaidStudent, directPaymentSchema, recordRenewal, sendFeeReminder } from "@/src/domains/joining/renewals";
import { newStudentSchema, studentDetailsSchema } from "@/src/domains/joining/validation";
import { cancelEmailChange, emailTaken, requestEmailChange } from "@/src/domains/profile/emailChange";
import { setAccountActive } from "@/src/domains/users/accounts";

const refresh = () => revalidatePath("/dashboard", "layout");

export async function addStudentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    const admin = await requireRole(["admin"]);
    const v = fields(fd);
    const requestId = v.requestId ? z.guid().parse(v.requestId) : undefined;
    const r = await addPaidStudent(newStudentSchema.parse(v), directPaymentSchema.parse(v), admin.id, requestId);
    refresh();
    revalidatePath("/join");
    redirect(`/dashboard/students/${r.studentProfileId}?added=${r.emailSent ? "emailed" : "no-email"}`);
  });
}

export async function recordRenewalAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    const admin = await requireRole(["admin"]);
    const v = fields(fd);
    const r = await recordRenewal(z.guid().parse(v.enrollmentId), directPaymentSchema.parse(v), admin.id);
    refresh();
    return r.emailSent ? "Payment saved. The student has been emailed." : "Payment saved, but the email to the student wasn't sent.";
  });
}

export async function setDueDateAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    await requireRole(["admin"]);
    const id = z.guid().parse(fd.get("enrollmentId"));
    const paidUntil = z.iso.date("Choose a valid date").or(z.literal("")).parse(fd.get("paidUntil")) || null;
    const [row] = await db
      .update(enrollments)
      .set({ paidUntil, feeRemindedAt: null, updatedAt: new Date() })
      .where(and(eq(enrollments.id, id), eq(enrollments.status, "active")))
      .returning({ id: enrollments.id });
    if (!row) throw new UserError("This student isn't in that batch any more.");
    refresh();
    return paidUntil ? `Saved. Next fee due ${formatDay(paidUntil)}.` : "Saved. No due date.";
  });
}

export async function remindFeeAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    await requireRole(["admin"]);
    const sent = await sendFeeReminder(z.guid().parse(fd.get("enrollmentId")));
    refresh();
    return `Emailed ${sent.join(" and ")}.`;
  });
}

export async function updateStudentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    await requireRole(["admin"]);
    const id = z.guid().parse(fd.get("studentId"));
    const { fullName, phone, ...rest } = studentDetailsSchema.parse(fields(fd));
    const updatedAt = new Date();
    await db.transaction(async (tx) => {
      const [p] = await tx
        .update(profiles)
        .set({ fullName, phone, updatedAt })
        .where(and(eq(profiles.id, id), eq(profiles.role, "student")))
        .returning({ id: profiles.id });
      if (!p) throw new UserError("Student not found.");
      await tx.update(studentProfiles).set({ ...rest, updatedAt }).where(eq(studentProfiles.profileId, id));
    });
    refresh();
    return "Saved.";
  });
}

/** The new address has to be confirmed from its own inbox, the same as when students change it themselves. */
export async function changeStudentEmailAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    await requireRole(["admin"]);
    const id = z.guid().parse(fd.get("studentId"));
    const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address")).parse(fd.get("email"));
    const [p] = await db.select().from(profiles).where(and(eq(profiles.id, id), eq(profiles.role, "student")));
    if (!p) throw new UserError("Student not found.");
    if (p.email.toLowerCase() === email) throw new UserError("That's already their login email.");
    if (await emailTaken(email, id)) throw new UserError("That email is already used by another account.");
    const sent = await requestEmailChange(p, email);
    if (!sent.success) {
      await cancelEmailChange(id);
      throw new UserError("The confirmation email couldn't be sent. Check the address and try again.");
    }
    return `We've sent a link to ${email}. The login email changes once they open it.`;
  });
}

/** For students and teachers. */
export async function setAccountActiveAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    await requireRole(["admin"]);
    const on = fd.get("active") === "1";
    const name = await setAccountActive(z.guid().parse(fd.get("profileId")), on);
    refresh();
    return on ? `${name} can log in again.` : `${name}'s account is switched off.`;
  });
}
