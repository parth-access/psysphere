import { and, asc, eq, inArray, isNull, lte, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { batches } from "@/db/schema/core/batches";
import { enrollments } from "@/db/schema/core/enrollments";
import { joinRequests } from "@/db/schema/core/joinRequests";
import { profiles } from "@/db/schema/core/profiles";
import { studentProfiles } from "@/db/schema/core/studentProfiles";
import { formatDay, istDateInput } from "@/lib/ids";
import { emailService } from "../email/service";
import { allPlans, PAYMENT_METHODS, type ClassLevel, type PaymentMethod } from "./plans";
import { holdsSeat } from "./seats";
import { assertSeatAvailable, enrollPaidRequest, JoinError } from "./service";
import { appUrl, newPayToken } from "./tokens";

const DAY = 86_400_000;

/** Fees due within this many days show up as "due soon". */
export const DUE_SOON_DAYS = 7;

function planFor(classLevel: ClassLevel, planId: string) {
  const plan = allPlans(classLevel).find((p) => p.id === planId);
  if (!plan) throw new JoinError("Choose a plan for this batch's class.");
  return {
    planId: plan.id,
    planName: plan.name,
    classLevel,
    // The database only knows two tracks; planId says when it's CUET-UG only.
    track: plan.track === "standard" ? ("standard" as const) : ("cuet" as const),
    listPrice: plan.amountInr,
  };
}

/** An active place in a running batch, with the details a payment for it needs. */
async function renewable(enrollmentId: string) {
  const [row] = await db
    .select({ e: enrollments, p: profiles, sp: studentProfiles, b: batches })
    .from(enrollments)
    .innerJoin(profiles, eq(profiles.id, enrollments.studentProfileId))
    .innerJoin(studentProfiles, eq(studentProfiles.profileId, enrollments.studentProfileId))
    .innerJoin(batches, eq(batches.id, enrollments.batchId))
    .where(eq(enrollments.id, enrollmentId));
  if (!row || row.e.status !== "active") throw new JoinError("This student isn't in that batch any more.");
  if (!row.b.isActive) throw new JoinError("This batch is closed, so its plan can't be renewed.");
  return {
    ...row,
    person: {
      studentProfileId: row.p.id,
      studentName: row.p.fullName,
      email: row.p.email.toLowerCase(),
      phone: row.p.phone ?? "",
      parentName: row.sp.guardianName ?? "",
      parentPhone: row.sp.guardianPhone ?? "",
      parentEmail: row.sp.guardianEmail,
      batchId: row.b.id,
      isRenewal: true,
    },
  };
}

/** A student paying for more time themselves. Returns the token for the payment page. */
export async function startRenewal(studentId: string, enrollmentId: string, planId: string) {
  const { person, b } = await renewable(enrollmentId);
  if (person.studentProfileId !== studentId) throw new JoinError("You're not in that batch.");
  const { listPrice, ...plan } = planFor(b.classLevel, planId);
  const token = newPayToken();
  const values = {
    ...person,
    ...plan,
    amountInr: listPrice,
    status: "approved" as const,
    approvedAt: new Date(),
    payTokenHash: token.hash,
    payTokenExpiresAt: token.expiresAt,
    razorpayOrderId: null, // the plan may have changed, so an old order can't be reused
    updatedAt: new Date(),
  };
  const [open] = await db
    .update(joinRequests)
    .set(values)
    .where(
      and(
        eq(joinRequests.studentProfileId, studentId),
        eq(joinRequests.batchId, b.id),
        eq(joinRequests.isRenewal, true),
        eq(joinRequests.status, "approved")
      )
    )
    .returning({ id: joinRequests.id });
  if (!open) await db.insert(joinRequests).values(values);
  return token.raw;
}

/* ------------------------------------------------------------------ */
/* Payments the admin types in                                         */
/* ------------------------------------------------------------------ */

export const directPaymentSchema = z.object({
  planId: z.string().min(1, "Choose a plan"),
  amountInr: z.coerce.number("Enter the amount received").int("Enter whole rupees").min(0, "The amount can't be below zero").max(1_000_000, "That amount looks too large"),
  method: z.enum(Object.keys(PAYMENT_METHODS) as [PaymentMethod, ...PaymentMethod[]], { message: "Choose how they paid" }),
  reference: z.string().max(100, "Keep the reference under 100 characters").transform((v) => v || null),
  paidOn: z.iso.date("Choose the date they paid"),
});
export type DirectPayment = z.infer<typeof directPaymentSchema>;

function paymentColumns(pay: DirectPayment, adminId: string) {
  const today = istDateInput(new Date());
  if (pay.paidOn > today) throw new JoinError("The payment date can't be in the future.");
  return {
    status: "paid" as const,
    amountInr: pay.amountInr,
    paidAt: pay.paidOn === today ? new Date() : new Date(`${pay.paidOn}T12:00:00+05:30`),
    paymentMethod: pay.method,
    paymentReference: pay.reference,
    // So Razorpay reporting this same payment later isn't taken for a second one.
    razorpayPaymentId: pay.method === "razorpay" ? pay.reference : null,
    approvedAt: new Date(),
    approvedBy: adminId,
    payTokenHash: null,
    payTokenExpiresAt: null,
    updatedAt: new Date(),
  };
}

async function finish(id: string) {
  const done = await enrollPaidRequest(id);
  if (!done.enrolled) {
    throw new JoinError("The payment is saved, but the last step failed. Open Join requests, go to the Paid tab and press Retry. Don't add it again.");
  }
  const [r] = await db.select({ studentProfileId: joinRequests.studentProfileId }).from(joinRequests).where(eq(joinRequests.id, id));
  return { studentProfileId: r.studentProfileId!, emailSent: done.emailSent };
}

/** Records a fee a current student paid directly, and gives them the time it covers. */
export async function recordRenewal(enrollmentId: string, pay: DirectPayment, adminId: string) {
  const { person, b } = await renewable(enrollmentId);
  const { planId, planName, classLevel, track } = planFor(b.classLevel, pay.planId);
  const [row] = await db
    .insert(joinRequests)
    .values({ ...person, planId, planName, classLevel, track, ...paymentColumns(pay, adminId) })
    .returning({ id: joinRequests.id });
  return finish(row.id);
}

export type NewStudent = {
  studentName: string;
  email: string;
  phone: string;
  parentName: string;
  parentPhone: string;
  parentEmail: string | null;
  batchId: string;
};

/**
 * Adds a student who paid directly: makes their login, puts them in the batch and emails them, as an online payment
 * would. Uses up the join request they already sent (`requestId`, or an open one for the same batch), so its
 * payment link stops working.
 */
export async function addPaidStudent(student: NewStudent, pay: DirectPayment, adminId: string, requestId?: string) {
  const email = student.email.toLowerCase();
  const [batch] = await db.select().from(batches).where(eq(batches.id, student.batchId));
  if (!batch?.isActive) throw new JoinError("Choose a batch that's running.");

  const [person] = await db
    .select({ role: profiles.role, isActive: profiles.isActive, status: enrollments.status })
    .from(profiles)
    .leftJoin(enrollments, and(eq(enrollments.studentProfileId, profiles.id), eq(enrollments.batchId, batch.id)))
    .where(eq(profiles.email, email));
  if (person && person.role !== "student") throw new JoinError(`${email} already belongs to a ${person.role} account.`);
  if (person && !person.isActive) throw new JoinError("This student's account is switched off. Switch it on from their page first.");
  if (person?.status === "active") throw new JoinError("This student is already in that batch. Open their page and record the payment there.");

  const OPEN = ["pending", "approved", "declined"] as const;
  const [request] = await db
    .select()
    .from(joinRequests)
    .where(
      requestId
        ? eq(joinRequests.id, requestId)
        : and(eq(joinRequests.email, email), eq(joinRequests.batchId, batch.id), eq(joinRequests.isRenewal, false), inArray(joinRequests.status, ["pending", "approved"]))
    )
    .limit(1);
  if (requestId && (!request || request.isRenewal || !OPEN.some((s) => s === request.status))) {
    throw new JoinError("That join request has already been used.");
  }
  if (!(request?.batchId === batch.id && holdsSeat(request))) await assertSeatAvailable(batch);

  const { planId, planName, classLevel, track } = planFor(batch.classLevel, pay.planId);
  const values = { ...student, email, planId, planName, classLevel, track, declineReason: null, ...paymentColumns(pay, adminId) };
  const [row] = request
    ? await db
        .update(joinRequests)
        .set(values)
        .where(and(eq(joinRequests.id, request.id), inArray(joinRequests.status, [...OPEN])))
        .returning({ id: joinRequests.id })
    : await db.insert(joinRequests).values(values).returning({ id: joinRequests.id });
  if (!row) throw new JoinError("That join request has just been paid online. Check the Enrolled tab.");
  return finish(row.id);
}

/* ------------------------------------------------------------------ */
/* Fees due                                                            */
/* ------------------------------------------------------------------ */

const soon = (now: Date) => istDateInput(new Date(now.getTime() + DUE_SOON_DAYS * DAY));

/** Students in running batches whose fee is late, due soon, or has no due date yet. Latest first, no date last. */
export async function feesDue(now = new Date()) {
  const today = istDateInput(now);
  const rows = await db
    .select({
      enrollmentId: enrollments.id,
      paidUntil: enrollments.paidUntil,
      remindedAt: enrollments.feeRemindedAt,
      studentId: profiles.id,
      name: profiles.fullName,
      email: profiles.email,
      phone: profiles.phone,
      parentPhone: studentProfiles.guardianPhone,
      isActive: profiles.isActive,
      batchName: batches.name,
    })
    .from(enrollments)
    .innerJoin(profiles, eq(profiles.id, enrollments.studentProfileId))
    .innerJoin(studentProfiles, eq(studentProfiles.profileId, enrollments.studentProfileId))
    .innerJoin(batches, eq(batches.id, enrollments.batchId))
    .where(and(eq(enrollments.status, "active"), eq(batches.isActive, true), or(isNull(enrollments.paidUntil), lte(enrollments.paidUntil, soon(now)))))
    .orderBy(asc(enrollments.paidUntil), asc(profiles.fullName));
  return {
    late: rows.filter((r) => r.paidUntil && r.paidUntil < today),
    soon: rows.filter((r) => r.paidUntil && r.paidUntil >= today),
    undated: rows.filter((r) => !r.paidUntil),
  };
}
export type FeeRow = Awaited<ReturnType<typeof feesDue>>["late"][number];

/** Emails the student, and their parent if we have an address, that the fee is due. Returns who was emailed. */
export async function sendFeeReminder(enrollmentId: string, now = new Date()) {
  const { e, p, sp, b } = await renewable(enrollmentId);
  if (!e.paidUntil) throw new JoinError("Set a due date for this student first.");
  const late = e.paidUntil < istDateInput(now);
  const sent: string[] = [];
  for (const to of new Set([p.email, sp.guardianEmail].filter((x): x is string => !!x))) {
    const r = await emailService.sendNotice(
      to,
      late ? "Fee overdue" : "Fee due soon",
      {
        eyebrow: "Fees",
        heading: late ? "Your fee is overdue" : "Your next fee is due soon",
        name: p.fullName,
        lines: [
          `The fee for ${b.name} ${late ? "was" : "is"} due on ${formatDay(e.paidUntil)}. Log in and open Fees & payments to choose a plan and pay.`,
          "If you've already paid us directly, please reply with the payment details.",
        ],
        button: { href: appUrl("/dashboard/my-payments"), label: "Pay the fee" },
      },
      "fee_reminder",
      "enrollment",
      e.id
    );
    if (r.success) sent.push(to);
  }
  if (!sent.length) throw new JoinError("The reminder email couldn't be sent. Try again, or message them instead.");
  await db.update(enrollments).set({ feeRemindedAt: now }).where(eq(enrollments.id, e.id));
  return sent;
}
