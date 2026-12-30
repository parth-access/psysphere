import { and, count, desc, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { joinRequests } from "@/db/schema/core/joinRequests";
import { batches } from "@/db/schema/core/batches";
import { contains } from "@/db/search";
import { JoinError } from "./service";

const isPaid = inArray(joinRequests.status, ["paid", "enrolled"]);

const matching = (q: string) =>
  and(isPaid, contains(q, joinRequests.studentName, joinRequests.email, joinRequests.phone, joinRequests.razorpayPaymentId, joinRequests.paymentReference));

/** Every payment, or one student's, newest first. */
export function listPayments(filter?: { profileId: string; email: string }, q = "") {
  return db
    .select({ r: joinRequests, batchName: batches.name })
    .from(joinRequests)
    .innerJoin(batches, eq(batches.id, joinRequests.batchId))
    .where(and(matching(q), filter && or(eq(joinRequests.studentProfileId, filter.profileId), eq(joinRequests.email, filter.email))))
    .orderBy(desc(joinRequests.paidAt), joinRequests.id)
    .$dynamic();
}

/** One page of the payments that match a search. */
export const listPaymentsPage = (page: number, pageSize: number, q: string) =>
  listPayments(undefined, q).limit(pageSize).offset((page - 1) * pageSize);

export const countPayments = (q: string) => db.$count(joinRequests, matching(q));

/**
 * Money received, less anything refunded, and number of payments in each month (Indian time, "2026-12"; null if the
 * date is missing). A refund comes off the month of the payment it belongs to.
 */
export function paymentsByMonth() {
  const month = sql<string | null>`to_char(${joinRequests.paidAt} at time zone 'Asia/Kolkata', 'YYYY-MM')`;
  return db
    .select({ month, amountInr: sql<number>`sum(${joinRequests.amountInr} - coalesce(${joinRequests.refundedInr}, 0))::int`, payments: count() })
    .from(joinRequests)
    .where(isPaid)
    .groupBy(sql`1`);
}

/** Notes how much of a payment has been given back in all. Moves no money. Zero clears a mistake. */
export async function recordRefund(id: string, refundedInr: number, note: string | null) {
  const [r] = await db.select({ amountInr: joinRequests.amountInr }).from(joinRequests).where(and(eq(joinRequests.id, id), isPaid));
  if (!r) throw new JoinError("Payment not found.");
  if (refundedInr > r.amountInr) throw new JoinError(`The refund can't be more than the ₹${r.amountInr.toLocaleString("en-IN")} they paid.`);
  await db
    .update(joinRequests)
    .set(
      refundedInr
        ? { refundedInr, refundNote: note, refundedAt: sql`coalesce(${joinRequests.refundedAt}, now())`, updatedAt: new Date() }
        : { refundedInr: null, refundNote: null, refundedAt: null, updatedAt: new Date() }
    )
    .where(eq(joinRequests.id, id));
}
