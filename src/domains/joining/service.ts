import { db } from "@/db";
import { batches } from "@/db/schema/core/batches";
import { enrollments } from "@/db/schema/core/enrollments";
import { profiles } from "@/db/schema/core/profiles";
import { joinRequests } from "@/db/schema/core/joinRequests";
import { and, eq, gt, inArray, or, sql, count } from "drizzle-orm";
import { emailService } from "../email/service";
import { provisionStudent } from "../onboarding/service";
import { addMonths, findPlan, paymentLabel, planMonths, type ClassLevel, type Track } from "./plans";
import { formatDay, istDateInput } from "@/lib/ids";
import { holdsSeat } from "./seats";
import { newPayToken, hashToken, appUrl } from "./tokens";
import { UserError } from "@/server/errors";
import { createRazorpayOrder, getRazorpayKeyId } from "@/server/integrations/razorpay";

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Tells the team about money that needs a person: a refund, or an account to finish by hand. */
async function alertPaymentProblem(subject: string, lines: string[], requestId?: string) {
  const html = `<h1>${esc(subject)}</h1>${lines.map((l) => `<p>${esc(l)}</p>`).join("")}
    <p><a href="${appUrl("/dashboard/join-requests")}">Open join requests</a></p>`;
  const r = await emailService.sendAdminAlert(`[Payment] ${subject}`, html, {
    type: "payment_problem",
    relatedEntityType: "join_request",
    relatedEntityId: requestId,
  });
  if (!r.success) console.error("[joining] payment alert not sent:", r.error);
}

export class JoinError extends UserError {}

/* ------------------------------------------------------------------ */
/* Batches & seats                                                     */
/* ------------------------------------------------------------------ */

/** Seats taken in each batch = active students + approved requests still inside their payment window + paid requests. */
async function seatsTaken(batchIds: string[]): Promise<Map<string, number>> {
  const taken = new Map(batchIds.map((id) => [id, 0]));
  if (batchIds.length === 0) return taken;
  const [enrolled, held] = await Promise.all([
    db
      .select({ batchId: enrollments.batchId, n: count() })
      .from(enrollments)
      .where(and(inArray(enrollments.batchId, batchIds), eq(enrollments.status, "active")))
      .groupBy(enrollments.batchId),
    db
      .select({ batchId: joinRequests.batchId, n: count() })
      .from(joinRequests)
      .where(
        and(
          inArray(joinRequests.batchId, batchIds),
          eq(joinRequests.isRenewal, false), // they already have their seat
          or(
            eq(joinRequests.status, "paid"),
            and(eq(joinRequests.status, "approved"), gt(joinRequests.payTokenExpiresAt, new Date()))
          )
        )
      )
      .groupBy(joinRequests.batchId),
  ]);
  for (const r of [...enrolled, ...held]) taken.set(r.batchId, taken.get(r.batchId)! + r.n);
  return taken;
}

export interface JoinableBatch {
  id: string;
  name: string;
  classLevel: ClassLevel;
  academicYear: string;
  schedule: string | null;
  teacherName: string | null;
  joinMode: "approval" | "open";
  capacity: number | null;
  seatsLeft: number | null;
}

export async function listJoinableBatches(): Promise<JoinableBatch[]> {
  const rows = await db
    .select({
      id: batches.id,
      name: batches.name,
      classLevel: batches.classLevel,
      academicYear: batches.academicYear,
      schedule: batches.schedule,
      capacity: batches.capacity,
      joinMode: batches.joinMode,
      teacherName: profiles.fullName,
    })
    .from(batches)
    .leftJoin(profiles, eq(profiles.id, batches.teacherId))
    .where(and(eq(batches.isActive, true), eq(batches.acceptingStudents, true)))
    .orderBy(batches.classLevel, batches.name);

  const taken = await seatsTaken(rows.filter((b) => b.capacity != null).map((b) => b.id));
  return rows.map((b) => ({
    ...b,
    seatsLeft: b.capacity == null ? null : Math.max(0, b.capacity - taken.get(b.id)!),
  }));
}

async function getJoinableBatch(batchId: string) {
  const [batch] = await db.select().from(batches).where(eq(batches.id, batchId)).limit(1);
  if (!batch || !batch.isActive || !batch.acceptingStudents) {
    throw new JoinError("This batch isn't taking new students right now.");
  }
  return batch;
}

export async function assertSeatAvailable(batch: { id: string; capacity: number | null }) {
  if (batch.capacity != null && (await seatsTaken([batch.id])).get(batch.id)! >= batch.capacity) {
    throw new JoinError("Sorry, this batch is full.");
  }
}

/* ------------------------------------------------------------------ */
/* Student creates a request                                           */
/* ------------------------------------------------------------------ */

export interface CreateJoinRequestInput {
  studentName: string;
  email: string;
  phone: string;
  parentName: string;
  parentPhone: string;
  parentEmail?: string | null;
  classLevel: ClassLevel;
  track: Track;
  planId: string;
  batchId: string;
  workshopId?: string | null;
}

export type CreateJoinRequestResult =
  | { kind: "pending"; requestId: string }
  | { kind: "pay"; payToken: string };

export async function createJoinRequest(input: CreateJoinRequestInput): Promise<CreateJoinRequestResult> {
  const email = input.email.trim().toLowerCase();
  const plan = findPlan(input.classLevel, input.track, input.planId);
  if (!plan) throw new JoinError("Please choose a valid plan.");

  const batch = await getJoinableBatch(input.batchId);
  if (batch.classLevel !== input.classLevel) {
    throw new JoinError("That batch is for a different class.");
  }

  // Already enrolled in this batch?
  const [already] = await db
    .select({ id: enrollments.id })
    .from(enrollments)
    .innerJoin(profiles, eq(profiles.id, enrollments.studentProfileId))
    .where(and(eq(profiles.email, email), eq(enrollments.batchId, batch.id), eq(enrollments.status, "active")))
    .limit(1);
  if (already) throw new JoinError("You're already in this batch. To pay for more time, log in and open Fees & payments.");

  // Reuse an open request for the same batch instead of creating duplicates.
  const [existing] = await db
    .select()
    .from(joinRequests)
    .where(
      and(
        eq(joinRequests.email, email),
        eq(joinRequests.batchId, batch.id),
        eq(joinRequests.isRenewal, false),
        inArray(joinRequests.status, ["pending", "approved"])
      )
    )
    .limit(1);

  const details = {
    studentName: input.studentName.trim(),
    phone: input.phone.trim(),
    parentName: input.parentName.trim(),
    parentPhone: input.parentPhone.trim(),
    parentEmail: input.parentEmail || null,
    classLevel: input.classLevel,
    // The database only knows two tracks. planId and planName say when it's CUET-UG only.
    track: input.track === "cuet_only" ? ("cuet" as const) : input.track,
    planId: plan.id,
    planName: plan.name,
    amountInr: plan.amountInr,
    workshopId: input.workshopId || null,
    updatedAt: new Date(),
  };

  if (batch.joinMode === "open" || existing?.status === "approved") {
    // Pay straight away.
    if (!holdsSeat(existing)) await assertSeatAvailable(batch);
    const token = newPayToken();
    const values = {
      ...details,
      status: "approved" as const,
      approvedAt: existing?.approvedAt ?? new Date(),
      payTokenHash: token.hash,
      payTokenExpiresAt: token.expiresAt,
      // plan may have changed, so the old order can't be reused
      razorpayOrderId: null,
    };
    if (existing) {
      await db.update(joinRequests).set(values).where(eq(joinRequests.id, existing.id));
    } else {
      await db.insert(joinRequests).values({ ...values, email, batchId: batch.id });
    }
    return { kind: "pay", payToken: token.raw };
  }

  // Approval needed.
  let requestId = existing?.id;
  if (existing) {
    await db.update(joinRequests).set(details).where(eq(joinRequests.id, existing.id));
  } else {
    const [row] = await db
      .insert(joinRequests)
      .values({ ...details, email, batchId: batch.id, status: "pending" })
      .returning({ id: joinRequests.id });
    requestId = row.id;

    await Promise.allSettled([
      emailService.sendJoinRequestReceived(
        email,
        { studentName: details.studentName, batchName: batch.name, planName: plan.name, amountInr: plan.amountInr },
        requestId
      ),
      emailService.sendNewJoinRequestInternal(
        {
          studentName: details.studentName,
          email,
          phone: details.phone,
          parentName: details.parentName,
          parentPhone: details.parentPhone,
          batchName: batch.name,
          planName: plan.name,
          amountInr: plan.amountInr,
          reviewUrl: appUrl("/dashboard/join-requests"),
        },
        requestId
      ),
    ]);
  }
  return { kind: "pending", requestId: requestId! };
}

/* ------------------------------------------------------------------ */
/* Admin decisions                                                     */
/* ------------------------------------------------------------------ */

export async function approveJoinRequest(id: string, adminId: string) {
  const [req] = await db.select().from(joinRequests).where(eq(joinRequests.id, id)).limit(1);
  if (!req) throw new JoinError("Request not found.");
  if (req.status !== "pending" && req.status !== "approved") {
    throw new JoinError(`This request is already ${req.status}.`);
  }
  const batch = await getJoinableBatch(req.batchId);
  if (!holdsSeat(req)) await assertSeatAvailable(batch);

  const token = newPayToken();
  await db
    .update(joinRequests)
    .set({
      status: "approved",
      approvedAt: new Date(),
      approvedBy: adminId,
      payTokenHash: token.hash,
      payTokenExpiresAt: token.expiresAt,
      updatedAt: new Date(),
    })
    .where(eq(joinRequests.id, id));

  const result = await emailService.sendJoinRequestApproved(
    req.email,
    {
      studentName: req.studentName,
      batchName: batch.name,
      planName: req.planName,
      amountInr: req.amountInr,
      payUrl: appUrl(`/join/pay/${token.raw}`),
    },
    id
  );
  return { emailSent: result.success };
}

export async function declineJoinRequest(id: string, reason: string | null) {
  const [req] = await db
    .update(joinRequests)
    .set({ status: "declined", declineReason: reason, payTokenHash: null, updatedAt: new Date() })
    .where(and(eq(joinRequests.id, id), inArray(joinRequests.status, ["pending", "approved"])))
    .returning();
  if (!req) throw new JoinError("Only pending or unpaid requests can be declined.");

  const [batch] = await db.select({ name: batches.name }).from(batches).where(eq(batches.id, req.batchId));
  await emailService.sendJoinRequestDeclined(
    req.email,
    { studentName: req.studentName, batchName: batch?.name ?? "the batch", reason },
    id
  );
}

/** Puts a declined request back in the "To approve" list. The student isn't emailed until it's approved. */
export async function reopenJoinRequest(id: string) {
  const [req] = await db.select().from(joinRequests).where(eq(joinRequests.id, id));
  if (req?.status !== "declined") throw new JoinError("Only declined requests can be reopened.");
  const [newer] = await db
    .select({ id: joinRequests.id })
    .from(joinRequests)
    .where(
      and(
        eq(joinRequests.email, req.email),
        eq(joinRequests.batchId, req.batchId),
        eq(joinRequests.isRenewal, false),
        inArray(joinRequests.status, ["pending", "approved", "paid"])
      )
    )
    .limit(1);
  if (newer) throw new JoinError("This student already has a newer request for the same batch.");
  await db
    .update(joinRequests)
    .set({ status: "pending", declineReason: null, payTokenExpiresAt: null, razorpayOrderId: null, approvedAt: null, approvedBy: null, updatedAt: new Date() })
    .where(and(eq(joinRequests.id, id), eq(joinRequests.status, "declined")));
}

/* ------------------------------------------------------------------ */
/* Payment                                                             */
/* ------------------------------------------------------------------ */

export async function getRequestByPayToken(rawToken: string) {
  if (!/^[a-f0-9]{64}$/.test(rawToken)) return null;
  const [row] = await db
    .select({ request: joinRequests, batchName: batches.name, schedule: batches.schedule, running: batches.isActive })
    .from(joinRequests)
    .innerJoin(batches, eq(batches.id, joinRequests.batchId))
    .where(eq(joinRequests.payTokenHash, hashToken(rawToken)))
    .limit(1);
  if (!row) return null;
  // Nobody can pay for a batch that has been closed.
  const expired = !row.running || !row.request.payTokenExpiresAt || row.request.payTokenExpiresAt < new Date();
  return { ...row, expired };
}

/** Creates (or reuses) the Razorpay order for a payment link. */
export async function createOrderForPayToken(rawToken: string) {
  const found = await getRequestByPayToken(rawToken);
  if (!found) throw new JoinError("This payment link isn't valid.");
  const { request } = found;
  if (request.status === "paid" || request.status === "enrolled") {
    throw new JoinError("This seat is already paid for.");
  }
  if (request.status !== "approved" || found.expired) {
    throw new JoinError("This payment link has expired. Please contact us for a new one.");
  }

  let orderId = request.razorpayOrderId;
  if (!orderId) {
    const order = await createRazorpayOrder({
      amountInr: request.amountInr,
      receipt: `jr_${request.id}`,
      notes: { joinRequestId: request.id, plan: request.planId },
    });
    // Only store if nobody else stored one meanwhile.
    const [updated] = await db
      .update(joinRequests)
      .set({ razorpayOrderId: order.id, updatedAt: new Date() })
      .where(and(eq(joinRequests.id, request.id), sql`${joinRequests.razorpayOrderId} is null`))
      .returning({ orderId: joinRequests.razorpayOrderId });
    if (updated?.orderId) {
      orderId = updated.orderId;
    } else {
      const [again] = await db
        .select({ orderId: joinRequests.razorpayOrderId })
        .from(joinRequests)
        .where(eq(joinRequests.id, request.id));
      orderId = again.orderId;
    }
  }

  return {
    keyId: getRazorpayKeyId(),
    orderId: orderId!,
    amountPaise: request.amountInr * 100,
    description: request.planName,
    prefill: { name: request.studentName, email: request.email, contact: request.phone },
  };
}

/**
 * Called after a verified payment (from Checkout or the webhook).
 * Idempotent: only the first call moves approved -> paid and creates the account.
 */
export async function finalizePaidOrder(orderId: string, paymentId: string) {
  const [claimed] = await db
    .update(joinRequests)
    .set({
      status: "paid",
      razorpayPaymentId: paymentId,
      paidAt: new Date(),
      payTokenHash: null,
      updatedAt: new Date(),
    })
    .where(and(eq(joinRequests.razorpayOrderId, orderId), eq(joinRequests.status, "approved")))
    .returning();

  if (!claimed) {
    const [current] = await db
      .select({ id: joinRequests.id, status: joinRequests.status, paymentId: joinRequests.razorpayPaymentId, name: joinRequests.studentName })
      .from(joinRequests)
      .where(eq(joinRequests.razorpayOrderId, orderId));
    if (!current) {
      // The student sent the join form again (which clears the order) while paying in another tab.
      console.error(`[joining] Payment ${paymentId} captured for order ${orderId}, which no join request has.`);
      await alertPaymentProblem("Payment with no join request", [
        `Razorpay payment ${paymentId} came in for order ${orderId}, but no join request has that order any more.`,
        "Find the student's request by their email, then refund the payment in the Razorpay dashboard or enrol them by hand.",
      ]);
      return { requestId: null, status: "unmatched" as const };
    }
    if (current.status !== "paid" && current.status !== "enrolled") {
      // Money was taken for a request that was declined (or reset) while the student was paying.
      console.error(`[joining] Payment ${paymentId} captured for ${current.status} request ${current.id}; refund or enrol by hand.`);
      await alertPaymentProblem(
        "Paid for a request that isn't open",
        [
          `Razorpay payment ${paymentId} came in for join request ${current.id}, which is "${current.status}".`,
          "Either refund it in the Razorpay dashboard, or open the request in the Declined tab and press “Add as paid” to enrol the student.",
        ],
        current.id
      );
    } else if (current.paymentId !== paymentId) {
      // The admin had already recorded a direct payment when this one came in.
      console.error(`[joining] Payment ${paymentId} captured for request ${current.id}, which was already paid.`);
      await alertPaymentProblem(
        `${current.name} may have paid twice`,
        [`Razorpay payment ${paymentId} came in for join request ${current.id}, which was already marked as paid.`, "If it's a second payment, refund it in the Razorpay dashboard."],
        current.id
      );
    }
    return { requestId: current.id, status: current.status };
  }

  await enrollPaidRequest(claimed.id);
  return { requestId: claimed.id, status: "enrolled" as const };
}

/**
 * Creates the account for a paid request and gives the student the time they paid for. A renewal only adds the time.
 * Admins can retry this if it failed. The time is added once, however often this runs.
 */
export async function enrollPaidRequest(id: string): Promise<{ enrolled: boolean; emailSent: boolean }> {
  const [req] = await db
    .select({ request: joinRequests, batchName: batches.name })
    .from(joinRequests)
    .innerJoin(batches, eq(batches.id, joinRequests.batchId))
    .where(eq(joinRequests.id, id));
  if (!req || req.request.status !== "paid") return { enrolled: req?.request.status === "enrolled", emailSent: false };
  const r = req.request;

  try {
    const account =
      r.isRenewal && r.studentProfileId
        ? null
        : await provisionStudent({
            studentName: r.studentName,
            email: r.email,
            phone: r.phone,
            parentName: r.parentName,
            parentPhone: r.parentPhone,
            parentEmail: r.parentEmail,
            batchId: r.batchId,
          });
    const studentProfileId = account?.userId ?? r.studentProfileId!;

    const paidUntil = await db.transaction(async (tx) => {
      const [claimed] = await tx
        .update(joinRequests)
        .set({ status: "enrolled", enrolledAt: new Date(), studentProfileId, provisioningError: null, updatedAt: new Date() })
        .where(and(eq(joinRequests.id, id), eq(joinRequests.status, "paid")))
        .returning({ id: joinRequests.id });
      if (!claimed) return null;

      const [e] = await tx
        .select()
        .from(enrollments)
        .where(and(eq(enrollments.studentProfileId, studentProfileId), eq(enrollments.batchId, r.batchId)))
        .for("update");
      if (!e) throw new Error("The student isn't in the batch any more.");
      // Time runs on from the last due date, so paying early loses nothing and paying late isn't free time.
      const from = e.status === "active" && e.paidUntil ? e.paidUntil : istDateInput(r.paidAt ?? new Date());
      const until = addMonths(from, planMonths(r.planId));
      await tx
        .update(enrollments)
        .set({
          paidUntil: until,
          feeRemindedAt: null,
          ...(e.status === "active" ? {} : { status: "active" as const, enrolledAt: new Date(), leftAt: null }),
          updatedAt: new Date(),
        })
        .where(eq(enrollments.id, e.id));
      return until;
    });
    if (!paidUntil) return { enrolled: true, emailSent: false };

    const sent = account
      ? await emailService.sendEnrollmentConfirmed(
          r.email,
          {
            studentName: r.studentName,
            studentId: account.studentId,
            email: r.email,
            batchName: req.batchName,
            planName: r.planName,
            amountInr: r.amountInr,
            paymentId: paymentLabel(r),
            passwordSetupUrl: account.passwordSetupUrl,
          },
          id
        )
      : await emailService.sendNotice(
          r.email,
          "Your plan is renewed",
          {
            eyebrow: "Payment received",
            heading: "Your plan is renewed",
            name: r.studentName,
            lines: ["Thank you, we've received your payment."],
            rows: [
              ["Batch", req.batchName],
              ["Plan", `${r.planName} · ₹${r.amountInr.toLocaleString("en-IN")}`],
              ["Payment", paymentLabel(r)],
              ["Next fee due", formatDay(paidUntil)],
            ],
            button: { href: appUrl("/dashboard/my-payments"), label: "See my payments" },
          },
          "renewal_confirmed",
          "join_request",
          id
        );
    return { enrolled: true, emailSent: sent.success };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[joining] Provisioning failed for request ${id}:`, message);
    await db
      .update(joinRequests)
      .set({ provisioningError: message, updatedAt: new Date() })
      .where(and(eq(joinRequests.id, id), eq(joinRequests.status, "paid")));
    await alertPaymentProblem(
      `${r.studentName} paid, but ${r.isRenewal ? "their plan wasn't renewed" : "their account wasn't created"}`,
      [`Payment ${paymentLabel(r) || "(unknown)"} for ${r.email}.`, `Error: ${message}`, "Retry from the Paid tab in Join requests."],
      id
    );
    return { enrolled: false, emailSent: false };
  }
}
