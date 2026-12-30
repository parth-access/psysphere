"use server";

import crypto from "crypto";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { profiles } from "@/db/schema/core/profiles";
import { requireRole } from "@/server/authorization/requireRole";
import { UserError } from "@/server/errors";
import { fields, formResult, type FormState } from "@/server/formResult";
import { passwordLink } from "@/src/domains/auth/links";
import { createAdminClient } from "@/src/domains/auth/server";
import { emailService } from "@/src/domains/email/service";

const teacherSchema = z.object({
  fullName: z.string().min(2, "Enter the teacher's name").max(100, "That name is too long"),
  email: z.string().toLowerCase().pipe(z.email("Enter a valid email address")),
});

/** Emails a link to set a password. True if it went out. */
async function sendInvite(t: { id: string; fullName: string; email: string }) {
  const passwordSetupUrl = await passwordLink(t.email, "recovery");
  if (!passwordSetupUrl) return false;
  const sent = await emailService.sendTeacherActivation(t.email, { teacherName: t.fullName, email: t.email, passwordSetupUrl }, t.id);
  if (!sent.success) console.error("[teachers] invite email failed:", sent.error);
  return sent.success;
}

export async function createTeacherAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    await requireRole(["admin"]);
    const { fullName, email } = teacherSchema.parse(fields(fd));
    const taken = `${email} already has an account here.`;
    const [existing] = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.email, email));
    if (existing) throw new UserError(taken);

    const auth = createAdminClient().auth.admin;
    const { data, error } = await auth.createUser({
      email,
      email_confirm: true,
      password: crypto.randomUUID(),
      user_metadata: { role: "teacher", full_name: fullName },
    });
    if (error || !data.user) {
      console.error("[teachers] account not created:", error?.message);
      throw new UserError(/already|exists|registered/i.test(error?.message ?? "") ? taken : "The account couldn't be made. Please try again.");
    }

    const id = data.user.id;
    try {
      await db.insert(profiles).values({ id, fullName, email, role: "teacher", isActive: true });
    } catch (err) {
      // Without a profile the login is useless, and would block trying again.
      await auth.deleteUser(id).catch((e) => console.error("[teachers] login left behind:", id, e));
      throw err;
    }

    const sent = await sendInvite({ id, fullName, email });
    revalidatePath("/dashboard", "layout");
    if (!sent) throw new UserError(`${fullName} is added, but the invite email didn't go. Press “Resend invite” next to their name.`);
    return `${fullName} is added. We've emailed them a link to set their password.`;
  });
}

export async function resendInviteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    await requireRole(["admin"]);
    const id = z.guid().parse(fd.get("profileId"));
    const [t] = await db.select().from(profiles).where(and(eq(profiles.id, id), eq(profiles.role, "teacher")));
    if (!t?.isActive) throw new UserError("Switch this teacher's account on first.");
    if (!(await sendInvite(t))) throw new UserError("The email didn't go. Please try again in a minute.");
    return `Sent to ${t.email}.`;
  });
}
