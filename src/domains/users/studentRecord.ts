import { and, desc, eq, isNotNull, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { assignmentAttempts } from "@/db/schema/academic/assignmentAttempts";
import { assignments } from "@/db/schema/academic/assignments";
import { attendance } from "@/db/schema/academic/attendance";
import { classSessions } from "@/db/schema/academic/classSessions";
import { evaluations } from "@/db/schema/academic/evaluations";
import { testAttempts, tests } from "@/db/schema/academic/tests";
import { batches } from "@/db/schema/core/batches";
import { enrollments } from "@/db/schema/core/enrollments";
import { profiles } from "@/db/schema/core/profiles";
import { studentProfiles } from "@/db/schema/core/studentProfiles";
import { listPayments } from "../joining/payments";

/** How many marks to list on a student's page. */
const RECENT = 20;

/** Everything the admin sees about one student, or null if there's no such student. */
export async function studentRecord(id: string) {
  const [student] = await db
    .select({ p: profiles, sp: studentProfiles })
    .from(profiles)
    .leftJoin(studentProfiles, eq(studentProfiles.profileId, profiles.id))
    .where(and(eq(profiles.id, id), eq(profiles.role, "student")));
  if (!student) return null;

  const [places, classes, assignmentMarks, testMarks, payments] = await Promise.all([
    db
      .select({ e: enrollments, batchId: batches.id, batchName: batches.name, classLevel: batches.classLevel, running: batches.isActive })
      .from(enrollments)
      .innerJoin(batches, eq(batches.id, enrollments.batchId))
      .where(eq(enrollments.studentProfileId, id))
      .orderBy(enrollments.status, desc(enrollments.enrolledAt)),
    db
      .select({
        marked: sql<number>`count(*)::int`,
        present: sql<number>`(count(*) filter (where ${attendance.status} = 'present'))::int`,
        excused: sql<number>`(count(*) filter (where ${attendance.status} = 'excused'))::int`,
      })
      .from(attendance)
      .innerJoin(classSessions, eq(classSessions.id, attendance.sessionId))
      .where(and(eq(attendance.studentProfileId, id), ne(classSessions.status, "cancelled"))),
    db
      .select({ id: assignments.id, title: assignments.title, marks: evaluations.marksObtained, max: assignments.maxMarks, at: evaluations.evaluatedAt })
      .from(evaluations)
      .innerJoin(assignmentAttempts, eq(assignmentAttempts.id, evaluations.assignmentAttemptId))
      .innerJoin(assignments, eq(assignments.id, assignmentAttempts.assignmentId))
      .where(and(eq(assignmentAttempts.studentProfileId, id), isNotNull(evaluations.marksObtained)))
      .orderBy(desc(evaluations.evaluatedAt))
      .limit(RECENT),
    db
      .select({
        id: tests.id, title: tests.title, marks: testAttempts.score, at: testAttempts.submittedAt,
        max: sql<number>`(jsonb_array_length(${testAttempts.questionOrder}) * ${tests.marksPerCorrect})::float`,
      })
      .from(testAttempts)
      .innerJoin(tests, eq(tests.id, testAttempts.testId))
      .where(and(eq(testAttempts.studentProfileId, id), isNotNull(testAttempts.score)))
      .orderBy(desc(testAttempts.submittedAt))
      .limit(RECENT),
    listPayments({ profileId: id, email: student.p.email }),
  ]);

  const marks = [
    ...assignmentMarks.map((m) => ({ ...m, kind: "Assignment", href: `/dashboard/assignments/${m.id}` })),
    ...testMarks.map((m) => ({ ...m, kind: "Test", href: `/dashboard/tests/${m.id}` })),
  ]
    .map((m) => ({ ...m, marks: Number(m.marks), max: Number(m.max) }))
    .sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0))
    .slice(0, RECENT);

  return { ...student, places, attendance: classes[0], marks, payments };
}
