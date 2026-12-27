import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { classQuizzes } from "@/db/schema/academic/classQuizzes";
import { enrollments } from "@/db/schema/core/enrollments";
import { getSessionUser } from "@/server/authorization/getProfile";
import { isUuid } from "@/lib/ids";
import { quizPhase } from "@/src/domains/quizzes/rules";

export const dynamic = "force-dynamic";

/** Whether a quiz in one of the student's batches is still open. Asked every few seconds while they're on it. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, getSessionUser()]);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const [quiz] = isUuid(id)
    ? await db
        .select({ releasedAt: classQuizzes.releasedAt, closesAt: classQuizzes.closesAt })
        .from(classQuizzes)
        .innerJoin(enrollments, and(eq(enrollments.batchId, classQuizzes.batchId), eq(enrollments.studentProfileId, user.id), eq(enrollments.status, "active")))
        .where(eq(classQuizzes.id, id))
    : [];
  if (!quiz) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ open: quizPhase(quiz) === "live" }, { headers: { "cache-control": "no-store" } });
}
