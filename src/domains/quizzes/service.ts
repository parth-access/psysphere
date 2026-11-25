import { and, asc, eq, gt, inArray, isNotNull, max, sql } from "drizzle-orm";
import { db } from "@/db";
import { classQuizzes, classQuizQuestions, classQuizResponses } from "@/db/schema/academic/classQuizzes";
import { classSessions } from "@/db/schema/academic/classSessions";
import { enrollments } from "@/db/schema/core/enrollments";
import { batches } from "@/db/schema/core/batches";
import { profiles } from "@/db/schema/core/profiles";

export type Quiz = typeof classQuizzes.$inferSelect;
export type QuizQuestion = typeof classQuizQuestions.$inferSelect;
export type QuizResponse = typeof classQuizResponses.$inferSelect;

/* Counts written as raw SQL: Drizzle renders an aliased subquery's table as just its alias. */
const questionCount = sql<number>`(select count(*)::int from class_quiz_questions qq where qq.quiz_id = ${classQuizzes.id})`.mapWith(Number);
const responseCount = sql<number>`(select count(*)::int from class_quiz_responses qr where qr.quiz_id = ${classQuizzes.id})`.mapWith(Number);

export async function getQuiz(id: string) {
  const [row] = await db
    .select({ quiz: classQuizzes, session: { id: classSessions.id, title: classSessions.title, topicTitle: classSessions.topicTitle, teacherId: classSessions.teacherId } })
    .from(classQuizzes)
    .innerJoin(classSessions, eq(classSessions.id, classQuizzes.sessionId))
    .where(eq(classQuizzes.id, id));
  return row ?? null;
}

export async function quizForSession(sessionId: string) {
  const [row] = await db.select().from(classQuizzes).where(eq(classQuizzes.sessionId, sessionId));
  return row ?? null;
}

export function quizQuestions(quizId: string) {
  return db.select().from(classQuizQuestions).where(eq(classQuizQuestions.quizId, quizId)).orderBy(asc(classQuizQuestions.position));
}

export async function responseOf(quizId: string, studentId: string) {
  const [row] = await db
    .select()
    .from(classQuizResponses)
    .where(and(eq(classQuizResponses.quizId, quizId), eq(classQuizResponses.studentProfileId, studentId)));
  return row ?? null;
}

export type StudentQuizSummary = { id: string; releasedAt: Date; closesAt: Date; questions: number; correct: number | null };

/** For a student's class list: each released quiz and the student's score, in one query. */
export async function studentQuizzesFor(sessionIds: string[], studentId: string) {
  const map = new Map<string, StudentQuizSummary>();
  if (sessionIds.length === 0) return map;
  const rows = await db
    .select({
      sessionId: classQuizzes.sessionId,
      id: classQuizzes.id,
      releasedAt: classQuizzes.releasedAt,
      closesAt: classQuizzes.closesAt,
      questions: questionCount,
      correct: classQuizResponses.correctCount,
    })
    .from(classQuizzes)
    .leftJoin(classQuizResponses, and(eq(classQuizResponses.quizId, classQuizzes.id), eq(classQuizResponses.studentProfileId, studentId)))
    .where(and(inArray(classQuizzes.sessionId, sessionIds), isNotNull(classQuizzes.releasedAt)));
  for (const r of rows) {
    if (r.releasedAt && r.closesAt) map.set(r.sessionId, { id: r.id, releasedAt: r.releasedAt, closesAt: r.closesAt, questions: r.questions, correct: r.correct });
  }
  return map;
}

/** Quizzes open right now in these batches that the student hasn't answered yet. */
export async function openQuizzesFor(batchIds: string[], studentId: string, now = new Date()) {
  if (batchIds.length === 0) return [];
  return db
    .select({ id: classQuizzes.id, closesAt: classQuizzes.closesAt, title: classSessions.title })
    .from(classQuizzes)
    .innerJoin(classSessions, eq(classSessions.id, classQuizzes.sessionId))
    .leftJoin(classQuizResponses, and(eq(classQuizResponses.quizId, classQuizzes.id), eq(classQuizResponses.studentProfileId, studentId)))
    .where(and(inArray(classQuizzes.batchId, batchIds), gt(classQuizzes.closesAt, now), sql`${classQuizResponses.id} is null`));
}

export type TeacherQuizSummary = { id: string; releasedAt: Date | null; closesAt: Date | null; questions: number; responses: number };

/** For the teacher's class list: question and answer counts per class, in one query. */
export async function teacherQuizzesFor(sessionIds: string[]) {
  const map = new Map<string, TeacherQuizSummary>();
  if (sessionIds.length === 0) return map;
  const rows = await db
    .select({ sessionId: classQuizzes.sessionId, id: classQuizzes.id, releasedAt: classQuizzes.releasedAt, closesAt: classQuizzes.closesAt, questions: questionCount, responses: responseCount })
    .from(classQuizzes)
    .where(inArray(classQuizzes.sessionId, sessionIds));
  for (const { sessionId, ...r } of rows) map.set(sessionId, r);
  return map;
}

/* Look-ups keyed by the class, so a teacher's page or action can run them all at once, without first
   waiting for the quiz's id. */

/** A class with its batch's name and teacher, so permission needs no second look-up. */
export async function classForQuiz(sessionId: string) {
  const [row] = await db
    .select({
      id: classSessions.id,
      title: classSessions.title,
      startsAt: classSessions.startsAt,
      batchId: classSessions.batchId,
      batchName: batches.name,
      batchTeacherId: batches.teacherId,
    })
    .from(classSessions)
    .innerJoin(batches, eq(batches.id, classSessions.batchId))
    .where(eq(classSessions.id, sessionId));
  return row ?? null;
}

/** Same rule as canManageBatch: admins run every class, teachers the classes of their own batches. */
export function runsClass(me: { id: string; role: string }, cls: { batchTeacherId: string | null }) {
  return me.role === "admin" || (me.role === "teacher" && cls.batchTeacherId === me.id);
}

export function questionsForSession(sessionId: string) {
  return db
    .select({ q: classQuizQuestions })
    .from(classQuizQuestions)
    .innerJoin(classQuizzes, eq(classQuizzes.id, classQuizQuestions.quizId))
    .where(eq(classQuizzes.sessionId, sessionId))
    .orderBy(asc(classQuizQuestions.position))
    .then((rows) => rows.map((r) => r.q));
}

/** How many questions the class's quiz has, and the position the next one takes. */
export async function questionStatsForSession(sessionId: string) {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int`.mapWith(Number), last: max(classQuizQuestions.position) })
    .from(classQuizQuestions)
    .innerJoin(classQuizzes, eq(classQuizzes.id, classQuizQuestions.quizId))
    .where(eq(classQuizzes.sessionId, sessionId));
  return { count: row?.count ?? 0, next: (row?.last ?? 0) + 1 };
}

/** Everyone enrolled in the class's batch, each with their response if they sent one. Names A to Z. */
export async function rosterForSession(sessionId: string) {
  const [students, responses] = await Promise.all([
    db
      .select({ id: profiles.id, name: profiles.fullName })
      .from(classSessions)
      .innerJoin(enrollments, and(eq(enrollments.batchId, classSessions.batchId), eq(enrollments.status, "active")))
      .innerJoin(profiles, eq(profiles.id, enrollments.studentProfileId))
      .where(eq(classSessions.id, sessionId))
      .orderBy(asc(profiles.fullName)),
    db
      .select({ r: classQuizResponses })
      .from(classQuizResponses)
      .innerJoin(classQuizzes, eq(classQuizzes.id, classQuizResponses.quizId))
      .where(eq(classQuizzes.sessionId, sessionId))
      .then((rows) => rows.map((x) => x.r)),
  ]);
  const byStudent = new Map(responses.map((r) => [r.studentProfileId, r]));
  return { students: students.map((s) => ({ ...s, response: byStudent.get(s.id) ?? null })), responses };
}

/**
 * Everyone's answers, but only once the quiz has closed, so a student's page can ask for them up front
 * without waiting to learn whether it's closed. A few seconds' leeway covers clock drift between servers.
 */
export function answersAfterClose(quizId: string) {
  return db
    .select({ answers: classQuizResponses.answers })
    .from(classQuizResponses)
    .innerJoin(classQuizzes, eq(classQuizzes.id, classQuizResponses.quizId))
    .where(and(eq(classQuizResponses.quizId, quizId), sql`${classQuizzes.closesAt} <= now() + interval '5 seconds'`));
}
