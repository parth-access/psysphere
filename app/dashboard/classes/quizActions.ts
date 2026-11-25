"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, isNull, max, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { classSessions } from "@/db/schema/academic/classSessions";
import { classQuizzes, classQuizQuestions } from "@/db/schema/academic/classQuizzes";
import { requireRole } from "@/server/authorization/requireRole";
import { canManageBatch } from "@/server/authorization/access";
import { optionId, parseBulkQuestions } from "@/src/domains/tests/logic";
import { MAX_QUIZ_QUESTIONS, QUIZ_MINUTES, quizPhase } from "@/src/domains/quizzes/rules";
import { quizForSession } from "@/src/domains/quizzes/service";
import type { FormState } from "@/app/dashboard/tests/actions";

class QuizError extends Error {}

const pagePath = (sessionId: string) => `/dashboard/classes/${sessionId}/quiz`;

function refresh(sessionId: string) {
  revalidatePath(pagePath(sessionId));
  revalidatePath("/dashboard/classes");
}

/** The class, if this teacher (or an admin) runs its batch. */
async function managedSession(raw: unknown) {
  const me = await requireRole(["admin", "teacher"]);
  const id = z.string().uuid().safeParse(raw);
  if (!id.success) throw new QuizError("Class not found.");
  const [session] = await db.select({ id: classSessions.id, batchId: classSessions.batchId }).from(classSessions).where(eq(classSessions.id, id.data));
  if (!session || !(await canManageBatch(me, session.batchId))) throw new QuizError("Class not found.");
  return { me, session };
}

/** The class's quiz, made on first use, refusing changes once it's been released. */
async function editableQuiz(raw: unknown) {
  const { me, session } = await managedSession(raw);
  await db.insert(classQuizzes).values({ sessionId: session.id, batchId: session.batchId, createdBy: me.id }).onConflictDoNothing();
  const quiz = await quizForSession(session.id);
  if (!quiz) throw new QuizError("Class not found.");
  if (quizPhase(quiz) !== "draft") throw new QuizError("This quiz has been released, so its questions can't change.");
  return { session, quiz };
}

async function questionStats(quizId: string) {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int`.mapWith(Number), last: max(classQuizQuestions.position) })
    .from(classQuizQuestions)
    .where(eq(classQuizQuestions.quizId, quizId));
  return { count: row?.count ?? 0, next: (row?.last ?? 0) + 1 };
}

/** The position for the first of `adding` new questions, if they fit. */
async function roomFor(quizId: string, adding: number) {
  const { count, next } = await questionStats(quizId);
  if (count + adding > MAX_QUIZ_QUESTIONS) throw new QuizError(`A class quiz can have up to ${MAX_QUIZ_QUESTIONS} questions.`);
  return next;
}

const fail = (err: unknown): FormState => {
  if (err instanceof QuizError) return { error: err.message };
  throw err;
};

export async function addQuizQuestionAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    const { session, quiz } = await editableQuiz(formData.get("sessionId"));
    const prompt = String(formData.get("prompt") ?? "").trim();
    if (!prompt) return { error: "Write the question" };
    if (prompt.length > 3000) return { error: "The question is too long" };
    const filled = [0, 1, 2, 3, 4, 5]
      .map((i) => ({ text: String(formData.get(`option${i}`) ?? "").trim(), i }))
      .filter((o) => o.text);
    if (filled.length < 2) return { error: "Add at least 2 options" };
    if (filled.some((o) => o.text.length > 500)) return { error: "Options must be under 500 characters" };
    const correctPos = filled.findIndex((o) => o.i === Number(formData.get("correct")));
    if (correctPos < 0) return { error: "Choose which option is right" };

    await db.insert(classQuizQuestions).values({
      quizId: quiz.id,
      position: await roomFor(quiz.id, 1),
      prompt,
      options: filled.map((o, n) => ({ id: optionId(n), text: o.text })),
      correctOptionId: optionId(correctPos),
      explanation: String(formData.get("explanation") ?? "").trim().slice(0, 3000) || null,
    });
    refresh(session.id);
    return { ok: "Question added" };
  } catch (err) {
    return fail(err);
  }
}

export async function bulkAddQuizQuestionsAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    const { session, quiz } = await editableQuiz(formData.get("sessionId"));
    const { questions, errors } = parseBulkQuestions(String(formData.get("text") ?? ""));
    if (errors.length) return { errors };
    const start = await roomFor(quiz.id, questions.length);
    await db.insert(classQuizQuestions).values(questions.map((q, i) => ({ ...q, quizId: quiz.id, position: start + i })));
    refresh(session.id);
    return { ok: `Added ${questions.length} question${questions.length === 1 ? "" : "s"}` };
  } catch (err) {
    return fail(err);
  }
}

/* Plain form actions below report back through ?notice= on the quiz page. */

function back(sessionId: string, notice: string): never {
  refresh(sessionId);
  redirect(`${pagePath(sessionId)}?notice=${encodeURIComponent(notice)}`);
}

async function guarded(raw: unknown, run: (s: { id: string }) => Promise<string>) {
  let sessionId = "";
  let notice: string;
  try {
    const { session } = await managedSession(raw);
    sessionId = session.id;
    notice = await run(session);
  } catch (err) {
    if (!(err instanceof QuizError) || !sessionId) throw err;
    notice = err.message;
  }
  back(sessionId, notice);
}

export async function deleteQuizQuestionAction(formData: FormData) {
  await guarded(formData.get("sessionId"), async (session) => {
    const { quiz } = await editableQuiz(session.id);
    const id = z.string().uuid().parse(formData.get("questionId"));
    await db.delete(classQuizQuestions).where(and(eq(classQuizQuestions.id, id), eq(classQuizQuestions.quizId, quiz.id)));
    return "Question removed.";
  });
}

export async function releaseQuizAction(formData: FormData) {
  await guarded(formData.get("sessionId"), async (session) => {
    const { quiz } = await editableQuiz(session.id);
    const minutes = Number(formData.get("minutes"));
    if (!(QUIZ_MINUTES as readonly number[]).includes(minutes)) throw new QuizError("Pick how long students get.");
    if ((await questionStats(quiz.id)).count === 0) throw new QuizError("Add at least one question first.");
    const now = new Date();
    // Only a draft can be released, even if two clicks race.
    await db
      .update(classQuizzes)
      .set({ releasedAt: now, closesAt: new Date(now.getTime() + minutes * 60_000), updatedAt: now })
      .where(and(eq(classQuizzes.id, quiz.id), isNull(classQuizzes.releasedAt)));
    return `Quiz released. Students have ${minutes} minutes.`;
  });
}

export async function closeQuizAction(formData: FormData) {
  await guarded(formData.get("sessionId"), async (session) => {
    const quiz = await quizForSession(session.id);
    if (!quiz || quizPhase(quiz) !== "live") throw new QuizError("This quiz isn't open.");
    const now = new Date();
    await db.update(classQuizzes).set({ closesAt: now, updatedAt: now }).where(eq(classQuizzes.id, quiz.id));
    return "Quiz closed. Students can now see the answers.";
  });
}
