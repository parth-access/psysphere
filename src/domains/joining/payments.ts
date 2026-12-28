import { and, count, desc, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { joinRequests } from "@/db/schema/core/joinRequests";
import { batches } from "@/db/schema/core/batches";

const PAID = ["paid", "enrolled"] as const;

/** Every payment, or one student's, newest first. */
export function listPayments(filter?: { profileId: string; email: string }) {
  const paid = inArray(joinRequests.status, [...PAID]);
  return db
    .select({ r: joinRequests, batchName: batches.name })
    .from(joinRequests)
    .innerJoin(batches, eq(batches.id, joinRequests.batchId))
    .where(filter ? and(paid, or(eq(joinRequests.studentProfileId, filter.profileId), eq(joinRequests.email, filter.email))) : paid)
    .orderBy(desc(joinRequests.paidAt), joinRequests.id)
    .$dynamic();
}

/** One page of all payments. */
export const listPaymentsPage = (page: number, pageSize: number) => listPayments().limit(pageSize).offset((page - 1) * pageSize);

/** Money received and number of payments in each month (Indian time, "2026-12"; null if the date is missing). */
export function paymentsByMonth() {
  const month = sql<string | null>`to_char(${joinRequests.paidAt} at time zone 'Asia/Kolkata', 'YYYY-MM')`;
  return db
    .select({ month, amountInr: sql<number>`sum(${joinRequests.amountInr})::int`, payments: count() })
    .from(joinRequests)
    .where(inArray(joinRequests.status, [...PAID]))
    .groupBy(sql`1`);
}
