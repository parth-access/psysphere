"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { classQuizResponses } from "@/db/schema/academic/classQuizzes";
import { requireRole } from "@/server/authorization/requireRole";
import { visibleBatchIds } from "@/server/authorization/access";
import { getSessionUser } from "@/server/authorization/getProfile";
import { acceptsAnswers, gradeAnswers } from "@/src/domains/quizzes/rules";
import { getQuiz, quizQuestions } from "@/src/domains/quizzes/service";

export type SubmitResult = { ok: true } | { error: string };

const request = z.object({ quizId: z.string().uuid(), answers: z.record(z.string(), z.string()) });

/** Takes a student's answers once. A second send (a double tap, a retry) keeps the first. */
export async function submitQuizAction(input: { quizId: string; answers: Record<string, string> }): Promise<SubmitResult> {
  const parsed = request.safeParse(input);
  const user = await getSessionUser();
  if (!parsed.success || !user) return { error: "Something went wrong. Please try again." };
  // One round: the role check, the student's batches, the quiz and its answer key.
  const [me, myBatches, row, questions] = await Promise.all([
    requireRole(["student"]),
    visibleBatchIds({ id: user.id, role: "student" }),
    getQuiz(parsed.data.quizId),
    quizQuestions(parsed.data.quizId),
  ]);
  if (!row || (myBatches !== "all" && !myBatches.includes(row.quiz.batchId))) return { error: "Quiz not found." };
  if (!acceptsAnswers(row.quiz)) return { error: "Time’s up. This quiz has closed." };

  const { answers, correct } = gradeAnswers(questions, parsed.data.answers);
  await db
    .insert(classQuizResponses)
    .values({ quizId: row.quiz.id, studentProfileId: me.id, answers, correctCount: correct })
    .onConflictDoNothing();
  revalidatePath(`/dashboard/quiz/${row.quiz.id}`);
  revalidatePath("/dashboard/my-classes");
  return { ok: true };
}
