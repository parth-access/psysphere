import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { batches } from "@/db/schema/core/batches";
import { enrollments } from "@/db/schema/core/enrollments";
import { profiles } from "@/db/schema/core/profiles";

/** Students in a batch, or in any running batch, whose account is on. Each once, however many batches they're in. */
export function studentsIn(batchId: string | null) {
  return db
    .selectDistinct({ id: profiles.id, name: profiles.fullName, email: profiles.email })
    .from(enrollments)
    .innerJoin(profiles, eq(profiles.id, enrollments.studentProfileId))
    .innerJoin(batches, eq(batches.id, enrollments.batchId))
    .where(and(eq(enrollments.status, "active"), eq(profiles.isActive, true), eq(batches.isActive, true), batchId ? eq(batches.id, batchId) : undefined));
}
