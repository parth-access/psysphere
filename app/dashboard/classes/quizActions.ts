"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { classQuizzes, classQuizQuestions } from "@/db/schema/academic/classQuizzes";
import { requireRole } from "@/server/authorization/requireRole";
import { optionId, parseBulkQuestions } from "@/src/domains/tests/logic";
import { MAX_QUIZ_QUESTIONS, QUIZ_MINUTES, quizPhase } from "@/src/domains/quizzes/rules";
import { classForQuiz, questionStatsForSession, quizForSession, runsClass, type Quiz } from "@/src/domains/quizzes/service";
import type { FormState } from "@/app/dashboard/tests/actions";

class QuizError extends Error {}

const pagePath = (sessionId: string) => `/dashboard/classes/${sessionId}/quiz`;

function refresh(sessionId: string) {
  revalidatePath(pagePath(sessionId));
  revalidatePath("/dashboard/classes");
}

/**
 * One round: the role check, the class with its batch's teacher, its quiz and its question count,
 * all keyed by the class so none waits for another. Refuses anyone who doesn't run the class.
 */
async function loadClass(raw: unknown) {
  const id = z.string().uuid().safeParse(raw);
  if (!id.success) throw new QuizError("Class not found.");
  const [me, cls, quiz, stats] = await Promise.all([
    requireRole(["admin", "teacher"]),
    classForQuiz(id.data),
    quizForSession(id.data),
    questionStatsForSession(id.data),
  ]);
  if (!cls || !runsClass(me, cls)) throw new QuizError("Class not found.");
  return { me, session: { id: cls.id, batchId: cls.batchId }, quiz, stats };
}

type Loaded = Awaited<ReturnType<typeof loadClass>>;

function assertDraft(quiz: Quiz) {
  if (quizPhase(quiz) !== "draft") throw new QuizError("This quiz has been released, so its questions can't change.");
}

/** The class's quiz for adding questions, made on first use. Costs no extra step once it exists. */
async function editableQuiz(raw: unknown) {
  const { me, session, quiz: found, stats } = await loadClass(raw);
  let quiz = found;
  if (!quiz) {
    // If another tab made it a moment ago, the insert does nothing and we read that one instead.
    [quiz] = await db.insert(classQuizzes).values({ sessionId: session.id, batchId: session.batchId, createdBy: me.id }).onConflictDoNothing().returning();
    quiz ??= (await quizForSession(session.id)) ?? undefined;
    if (!quiz) throw new QuizError("Class not found.");
  }
  assertDraft(quiz);
  return { session, quiz, stats };
}

/** The position for the first of `adding` new questions, if they fit. */
function roomFor(stats: Loaded["stats"], adding: number) {
  if (stats.count + adding > MAX_QUIZ_QUESTIONS) throw new QuizError(`A class quiz can have up to ${MAX_QUIZ_QUESTIONS} questions.`);
  return stats.next;
}

const fail = (err: unknown): FormState => {
  if (err instanceof QuizError) return { error: err.message };
  throw err;
};

export async function addQuizQuestionAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    const { session, quiz, stats } = await editableQuiz(formData.get("sessionId"));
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
      position: roomFor(stats, 1),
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
    const { session, quiz, stats } = await editableQuiz(formData.get("sessionId"));
    const { questions, errors } = parseBulkQuestions(String(formData.get("text") ?? ""));
    if (errors.length) return { errors };
    const start = roomFor(stats, questions.length);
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

async function guarded(raw: unknown, run: (loaded: Loaded) => Promise<string>) {
  let sessionId = "";
  let notice: string;
  try {
    const loaded = await loadClass(raw);
    sessionId = loaded.session.id;
    notice = await run(loaded);
  } catch (err) {
    if (!(err instanceof QuizError) || !sessionId) throw err;
    notice = err.message;
  }
  back(sessionId, notice);
}

export async function deleteQuizQuestionAction(formData: FormData) {
  await guarded(formData.get("sessionId"), async ({ quiz }) => {
    if (!quiz) return "Question removed.";
    assertDraft(quiz);
    const id = z.string().uuid().parse(formData.get("questionId"));
    await db.delete(classQuizQuestions).where(and(eq(classQuizQuestions.id, id), eq(classQuizQuestions.quizId, quiz.id)));
    return "Question removed.";
  });
}

export async function releaseQuizAction(formData: FormData) {
  await guarded(formData.get("sessionId"), async ({ quiz, stats }) => {
    if (!quiz || stats.count === 0) throw new QuizError("Add at least one question first.");
    assertDraft(quiz);
    const minutes = Number(formData.get("minutes"));
    if (!(QUIZ_MINUTES as readonly number[]).includes(minutes)) throw new QuizError("Pick how long students get.");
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
  await guarded(formData.get("sessionId"), async ({ quiz }) => {
    if (!quiz || quizPhase(quiz) !== "live") throw new QuizError("This quiz isn't open.");
    const now = new Date();
    await db.update(classQuizzes).set({ closesAt: now, updatedAt: now }).where(eq(classQuizzes.id, quiz.id));
    return "Quiz closed. Students can now see the answers.";
  });
}
