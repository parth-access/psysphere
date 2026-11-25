import { and, asc, eq, gt, inArray, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { classQuizzes, classQuizQuestions, classQuizResponses } from "@/db/schema/academic/classQuizzes";
import { classSessions } from "@/db/schema/academic/classSessions";
import { enrollments } from "@/db/schema/core/enrollments";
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

/** Everyone enrolled in the batch, each with their response if they sent one. Names A to Z. */
export async function quizRoster(quiz: Quiz) {
  const [students, responses] = await Promise.all([
    db
      .select({ id: profiles.id, name: profiles.fullName })
      .from(enrollments)
      .innerJoin(profiles, eq(profiles.id, enrollments.studentProfileId))
      .where(and(eq(enrollments.batchId, quiz.batchId), eq(enrollments.status, "active")))
      .orderBy(asc(profiles.fullName)),
    db.select().from(classQuizResponses).where(eq(classQuizResponses.quizId, quiz.id)),
  ]);
  const byStudent = new Map(responses.map((r) => [r.studentProfileId, r]));
  return { students: students.map((s) => ({ ...s, response: byStudent.get(s.id) ?? null })), responses };
}
