import { pgTable, uuid, text, integer, timestamp, jsonb, index, unique, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { classSessions } from "./classSessions";
import { batches } from "../core/batches";
import { profiles } from "../core/profiles";
import { timestamps } from "../common";
import type { TestOption } from "./tests";

/**
 * A short MCQ quiz the teacher releases near the end of one class.
 * Hidden until releasedAt; students can answer until closesAt, then answers unlock.
 */
export const classQuizzes = pgTable(
  "class_quizzes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id").notNull().references(() => classSessions.id, { onDelete: "cascade" }),
    /** Copied from the class so students' look-ups need no join. */
    batchId: uuid("batch_id").notNull().references(() => batches.id, { onDelete: "cascade" }),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    closesAt: timestamp("closes_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => profiles.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    unique("class_quizzes_session_unique").on(t.sessionId),
    index("class_quizzes_batch_closes_idx").on(t.batchId, t.closesAt),
    check("class_quizzes_window_check", sql`${t.closesAt} is null or ${t.releasedAt} is not null`),
  ]
);

export const classQuizQuestions = pgTable(
  "class_quiz_questions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    quizId: uuid("quiz_id").notNull().references(() => classQuizzes.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    prompt: text("prompt").notNull(),
    options: jsonb("options").$type<TestOption[]>().notNull(),
    correctOptionId: text("correct_option_id").notNull(),
    explanation: text("explanation"),
    ...timestamps,
  },
  (t) => [index("class_quiz_questions_quiz_idx").on(t.quizId, t.position)]
);

/** One per student per quiz, sent once. Scored on the server when it arrives. */
export const classQuizResponses = pgTable(
  "class_quiz_responses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    quizId: uuid("quiz_id").notNull().references(() => classQuizzes.id, { onDelete: "cascade" }),
    studentProfileId: uuid("student_profile_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
    /** questionId -> chosen option id. Skipped questions are left out. */
    answers: jsonb("answers").$type<Record<string, string>>().notNull(),
    correctCount: integer("correct_count").notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    unique("class_quiz_responses_quiz_student_unique").on(t.quizId, t.studentProfileId),
    index("class_quiz_responses_student_idx").on(t.studentProfileId),
  ]
);
