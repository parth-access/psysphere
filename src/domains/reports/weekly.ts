import { and, count, eq, gte, lt, inArray, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { enrollments } from "@/db/schema/core/enrollments";
import { profiles } from "@/db/schema/core/profiles";
import { studentProfiles } from "@/db/schema/core/studentProfiles";
import { batches } from "@/db/schema/core/batches";
import { classSessions } from "@/db/schema/academic/classSessions";
import { attendance } from "@/db/schema/academic/attendance";
import { assignments } from "@/db/schema/academic/assignments";
import { assignmentAttempts } from "@/db/schema/academic/assignmentAttempts";
import { evaluations } from "@/db/schema/academic/evaluations";
import { tests, testQuestions, testAttempts } from "@/db/schema/academic/tests";
import { reportStart } from "./window";
import { finalizeExpiredFor } from "../tests/service";
import { emailService } from "../email/service";
import { getSettings } from "../settings/service";
import { appUrl } from "../joining/tokens";

const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", ...o });

/** Emails every active student's parent (or the student) a summary of the past 7 days. */
export async function sendWeeklyReports(now = new Date()) {
  if (!(await getSettings()).weeklyReports) return { skipped: "Weekly reports are turned off in Settings." };
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const weekAhead = new Date(now.getTime() + 7 * 86_400_000);
  const weekLabel = `${fmt(weekAgo, { day: "numeric", month: "short" })} – ${fmt(now, { day: "numeric", month: "short" })}`;

  const students = await db
    .select({
      id: profiles.id,
      name: profiles.fullName,
      email: profiles.email,
      parentEmail: studentProfiles.guardianEmail,
      batchId: batches.id,
      batchName: batches.name,
      enrolledAt: enrollments.enrolledAt,
    })
    .from(enrollments)
    .innerJoin(profiles, eq(profiles.id, enrollments.studentProfileId))
    .innerJoin(batches, eq(batches.id, enrollments.batchId))
    .leftJoin(studentProfiles, eq(studentProfiles.profileId, profiles.id))
    .where(and(eq(enrollments.status, "active"), eq(profiles.isActive, true), eq(batches.isActive, true)));

  if (students.length === 0) return { students: 0, sent: 0, failed: 0 };

  // Everything is read once for all batches and students, then sorted out per student below.
  const batchIds = [...new Set(students.map((s) => s.batchId))];
  const studentIds = [...new Set(students.map((s) => s.id))];
  const [sessions, open, closedTests, nextTests, results] = await Promise.all([
    db
      .select({ id: classSessions.id, batchId: classSessions.batchId, title: classSessions.title, startsAt: classSessions.startsAt, status: classSessions.status })
      .from(classSessions)
      .where(and(inArray(classSessions.batchId, batchIds), gte(classSessions.startsAt, weekAgo), lt(classSessions.startsAt, weekAhead)))
      .orderBy(classSessions.startsAt),
    db
      .select({ id: assignments.id, batchId: assignments.batchId, title: assignments.title, dueAt: assignments.dueAt })
      .from(assignments)
      .where(and(inArray(assignments.batchId, batchIds), gte(assignments.dueAt, weekAgo), lt(assignments.dueAt, weekAhead)))
      .orderBy(assignments.dueAt),
    // Tests that closed this week (marks are only shown once a test closes) and ones opening next week.
    db
      .select({
        id: tests.id, batchId: tests.batchId, title: tests.title, closesAt: tests.closesAt, marksPerCorrect: tests.marksPerCorrect,
        questions: count(testQuestions.id),
      })
      .from(tests)
      .leftJoin(testQuestions, eq(testQuestions.testId, tests.id))
      .where(and(inArray(tests.batchId, batchIds), isNotNull(tests.publishedAt), gte(tests.closesAt, weekAgo), lt(tests.closesAt, now)))
      .groupBy(tests.id)
      .orderBy(tests.closesAt),
    db
      .select({ batchId: tests.batchId, title: tests.title, opensAt: tests.opensAt })
      .from(tests)
      .where(and(inArray(tests.batchId, batchIds), isNotNull(tests.publishedAt), gte(tests.opensAt, now), lt(tests.opensAt, weekAhead)))
      .orderBy(tests.opensAt),
    db
      .select({
        studentId: assignmentAttempts.studentProfileId, batchId: assignments.batchId,
        title: assignments.title, max: assignments.maxMarks, marks: evaluations.marksObtained, feedback: evaluations.teacherFeedback,
      })
      .from(evaluations)
      .innerJoin(assignmentAttempts, eq(assignmentAttempts.id, evaluations.assignmentAttemptId))
      .innerJoin(assignments, eq(assignments.id, assignmentAttempts.assignmentId))
      .where(and(inArray(assignmentAttempts.studentProfileId, studentIds), inArray(assignments.batchId, batchIds), isNotNull(assignments.resultsPublishedAt), gte(assignments.resultsPublishedAt, weekAgo))),
  ]);

  await finalizeExpiredFor(closedTests.map((t) => t.id), now);
  const held = sessions.filter((s) => s.startsAt < now && s.status !== "cancelled");
  const [present, submitted, attempts] = await Promise.all([
    db
      .select({ studentId: attendance.studentProfileId, sessionId: attendance.sessionId })
      .from(attendance)
      .where(and(inArray(attendance.sessionId, held.map((s) => s.id)), eq(attendance.status, "present"))),
    db
      .select({ studentId: assignmentAttempts.studentProfileId, assignmentId: assignmentAttempts.assignmentId })
      .from(assignmentAttempts)
      .where(inArray(assignmentAttempts.assignmentId, open.map((o) => o.id))),
    db
      .select({ studentId: testAttempts.studentProfileId, testId: testAttempts.testId, score: testAttempts.score, total: sql<number>`jsonb_array_length(${testAttempts.questionOrder})` })
      .from(testAttempts)
      .where(and(inArray(testAttempts.testId, closedTests.map((t) => t.id)), isNotNull(testAttempts.submittedAt))),
  ]);
  const pair = (studentId: string, id: string) => `${studentId}:${id}`;
  const wasPresent = new Set(present.map((a) => pair(a.studentId, a.sessionId)));
  const hasSubmitted = new Set(submitted.map((a) => pair(a.studentId, a.assignmentId)));
  const attemptOf = new Map(attempts.map((a) => [pair(a.studentId, a.testId), a]));

  let sent = 0;
  let failed = 0;
  for (const st of students) {
    try {
      const since = reportStart(weekAgo, st.enrolledAt);
      const mine = <T extends { batchId: string }>(rows: T[]) => rows.filter((x) => x.batchId === st.batchId);
      const classes = mine(held).filter((s) => s.startsAt >= since);
      const testResults = mine(closedTests).filter((t) => t.closesAt >= since).map((t) => {
        const a = attemptOf.get(pair(st.id, t.id));
        return a
          ? { title: `Test: ${t.title}`, marks: Number(a.score), max: Number(a.total) * Number(t.marksPerCorrect), feedback: null }
          : { title: `Test: ${t.title} (not taken)`, marks: 0, max: t.questions * Number(t.marksPerCorrect), feedback: null };
      });
      const upcoming = mine(sessions).filter((s) => s.startsAt >= now && s.status === "scheduled").slice(0, 5);

      const r = await emailService.sendWeeklyReport(
        st.parentEmail || st.email,
        {
          studentName: st.name,
          batchName: st.batchName,
          weekLabel,
          attended: classes.filter((s) => wasPresent.has(pair(st.id, s.id))).length,
          totalClasses: classes.length,
          results: [
            ...mine(results).filter((x) => x.studentId === st.id).map((x) => ({ title: x.title, marks: Number(x.marks ?? 0), max: Number(x.max), feedback: x.feedback })),
            ...testResults,
          ],
          pendingWork: mine(open).filter((o) => o.dueAt >= since && !hasSubmitted.has(pair(st.id, o.id))).map((o) => ({ title: o.title, dueText: fmt(o.dueAt, { weekday: "short", day: "numeric", month: "short" }) })),
          upcoming: [
            ...upcoming.map((u) => ({ title: u.title, startsAt: u.startsAt })),
            ...mine(nextTests).map((t) => ({ title: `Test: ${t.title}`, startsAt: t.opensAt })),
          ]
            .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
            .map((u) => ({ title: u.title, whenText: fmt(u.startsAt, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) })),
          dashboardUrl: appUrl("/dashboard/student"),
        },
        st.id
      );
      if (r.success) sent++; else failed++;
    } catch (err) {
      failed++;
      console.error(`[weekly report] ${st.id}`, err);
    }
  }
  return { students: students.length, sent, failed };
}
