import { and, asc, desc, eq, gt, inArray, lte } from "drizzle-orm";
import Link from "next/link";
import { ListChecks, PlayCircle, Video } from "lucide-react";
import { db } from "@/db";
import { classSessions } from "@/db/schema/academic/classSessions";
import { attendance } from "@/db/schema/academic/attendance";
import { batches } from "@/db/schema/core/batches";
import { PageHeader } from "@/features/dashboard/ui/PageHeader";
import { DashboardCard } from "@/features/dashboard/ui/DashboardCard";
import { enforcePageRole } from "@/server/authorization/requireRole";
import { ROLES } from "@/server/authorization/roles";
import { visibleBatchIds } from "@/server/authorization/access";
import { formatIST } from "@/lib/ids";
import { recordingsFor, settleRecordings, type Recording } from "@/src/domains/recordings/service";
import { isWatchable, timeLeftLabel } from "@/src/domains/recordings/limits";
import { openQuizzesFor, studentQuizzesFor, type StudentQuizSummary } from "@/src/domains/quizzes/service";
import { quizPhase } from "@/src/domains/quizzes/rules";
import { LiveQuizBanner } from "@/features/quizzes/ui/LiveQuizBanner";
import { AutoRefresh } from "@/features/dashboard/ui/AutoRefresh";

export const dynamic = "force-dynamic";

const ATT: Record<string, [string, string]> = {
  present: ["Present", "bg-sage-100 text-sage-600"],
  absent: ["Absent", "bg-rose-100 text-rose-600"],
  excused: ["Excused", "bg-paper-deep text-ink-700"],
};

function RecordingLink({ sessionId, recording }: { sessionId: string; recording?: Recording }) {
  if (!recording) return null;
  if (isWatchable(recording)) {
    return (
      <Link href={`/dashboard/recordings/${sessionId}`} className="inline-flex min-h-10 items-center gap-2 rounded-full border border-line bg-white px-4 text-sm font-semibold text-ink-900 hover:bg-paper">
        <PlayCircle className="h-4 w-4" aria-hidden="true" /> Watch recording · {timeLeftLabel(recording.expiresAt!)}
      </Link>
    );
  }
  if (recording.status === "expired" || recording.status === "ready") return <span className="text-sm text-ink-500">Recording expired</span>;
  return null;
}

function QuizChip({ quiz }: { quiz?: StudentQuizSummary }) {
  if (!quiz) return null;
  const live = quizPhase(quiz) === "live";
  // An open, unanswered quiz is in the banner at the top, so the row only needs a quiet link.
  const text = quiz.correct !== null && !live ? `Quiz ${quiz.correct}/${quiz.questions}` : live ? (quiz.correct !== null ? "Quiz sent" : "Take quiz") : "Quiz answers";
  return (
    <Link href={`/dashboard/quiz/${quiz.id}`} className="inline-flex min-h-10 items-center gap-2 rounded-full border border-line bg-white px-4 text-sm font-semibold text-ink-900 hover:bg-paper">
      <ListChecks className="h-4 w-4" aria-hidden="true" /> {text}
    </Link>
  );
}

export default async function MyClassesPage() {
  const me = await enforcePageRole([ROLES.STUDENT]);
  const [, ids] = await Promise.all([settleRecordings(), visibleBatchIds(me)]);
  const batchIds = ids === "all" ? [] : ids;
  const now = new Date();
  const soon = new Date(now.getTime() - 90 * 60_000); // keep a class "upcoming" until 90 min after start

  if (batchIds.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="My classes" />
        <DashboardCard><p className="text-sm text-ink-500">You’re not in a batch yet.</p></DashboardCard>
      </div>
    );
  }

  const [upcoming, past, attended, liveQuizzes] = await Promise.all([
    db
      .select({ s: classSessions, batchName: batches.name })
      .from(classSessions)
      .innerJoin(batches, eq(batches.id, classSessions.batchId))
      .where(and(inArray(classSessions.batchId, batchIds), gt(classSessions.startsAt, soon)))
      .orderBy(asc(classSessions.startsAt))
      .limit(20),
    db
      .select({ s: classSessions, batchName: batches.name })
      .from(classSessions)
      .innerJoin(batches, eq(batches.id, classSessions.batchId))
      .where(and(inArray(classSessions.batchId, batchIds), lte(classSessions.startsAt, soon)))
      .orderBy(desc(classSessions.startsAt))
      .limit(40),
    db.select({ sessionId: attendance.sessionId, status: attendance.status }).from(attendance).where(eq(attendance.studentProfileId, me.id)),
    openQuizzesFor(batchIds, me.id, now),
  ]);
  const att = Object.fromEntries(attended.map((a) => [a.sessionId, a.status]));

  const shownIds = [...upcoming, ...past].map(({ s }) => s.id);
  const [recordings, quizzes] = await Promise.all([recordingsFor(shownIds), studentQuizzesFor(shownIds, me.id)]);
  // While a class is on, check every 20 seconds so a quiz the teacher releases shows up without a refresh.
  const classOn = upcoming.some(({ s }) => s.status !== "cancelled" && s.startsAt.getTime() - 10 * 60_000 <= now.getTime() && now.getTime() <= s.endsAt.getTime() + 30 * 60_000);

  return (
    <div className="space-y-6">
      {(classOn || liveQuizzes.length > 0) && <AutoRefresh seconds={20} />}
      <PageHeader title="My classes" description="Join live classes and see your attendance." />
      <LiveQuizBanner quizzes={liveQuizzes} />
      {!me.googleUserId && (
        <p className="rounded-xl border border-marigold-100 bg-marigold-100 px-4 py-3 text-sm text-gold-700">
          Your attendance is taken from Google Meet.{" "}
          <Link href="/dashboard/profile" className="font-semibold underline underline-offset-2">Link the Google account you join with</Link>{" "}
          so it’s always counted.
        </p>
      )}
      <DashboardCard title="Coming up">
        {upcoming.length === 0 ? <p className="text-sm text-ink-500">No classes scheduled yet.</p> : (
          <ul className="divide-y divide-line">
            {upcoming.map(({ s, batchName }) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div className="min-w-0">
                  <p className="font-semibold text-ink-900">{s.title}</p>
                  <p className="text-sm text-ink-500">{s.topicTitle} · {batchName} · {formatIST(s.startsAt)}</p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <QuizChip quiz={quizzes.get(s.id)} />
                  <RecordingLink sessionId={s.id} recording={recordings.get(s.id)} />
                  {s.status !== "cancelled" ? (
                    <a href={s.meetingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-full bg-forest-800 px-4 text-sm font-semibold text-paper hover:bg-forest-900">
                      <Video className="h-4 w-4" aria-hidden="true" /> Join
                    </a>
                  ) : <span className="text-sm font-semibold text-rose-600">Cancelled</span>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </DashboardCard>
      <DashboardCard title="Past classes">
        {past.length === 0 ? <p className="text-sm text-ink-500">None yet.</p> : (
          <ul className="divide-y divide-line">
            {past.map(({ s, batchName }) => {
              const a = ATT[att[s.id] ?? ""];
              return (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="font-medium text-ink-900">{s.title}</p>
                    <p className="text-sm text-ink-500">{batchName} · {formatIST(s.startsAt)}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <QuizChip quiz={quizzes.get(s.id)} />
                    <RecordingLink sessionId={s.id} recording={recordings.get(s.id)} />
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${a ? a[1] : "bg-paper-deep text-ink-500"}`}>{a ? a[0] : "Not marked"}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </DashboardCard>
    </div>
  );
}
