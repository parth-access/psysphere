import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { ArrowLeft, Radio, Trash2, Users } from "lucide-react";
import { db } from "@/db";
import { classSessions } from "@/db/schema/academic/classSessions";
import { batches } from "@/db/schema/core/batches";
import { enforcePageRole } from "@/server/authorization/requireRole";
import { ROLES } from "@/server/authorization/roles";
import { canManageBatch } from "@/server/authorization/access";
import { PageHeader } from "@/features/dashboard/ui/PageHeader";
import { DashboardCard } from "@/features/dashboard/ui/DashboardCard";
import { AutoRefresh } from "@/features/dashboard/ui/AutoRefresh";
import { SubmitButton } from "@/features/shared/ui/SubmitButton";
import { ConfirmForm } from "@/features/tests/ui/ConfirmForm";
import { BulkPasteForm, QuestionForm } from "@/features/tests/ui/TestForms";
import { Countdown } from "@/features/quizzes/ui/Countdown";
import { QuestionBreakdown } from "@/features/quizzes/ui/QuestionBreakdown";
import { formatIST } from "@/lib/ids";
import { quizForSession, quizQuestions, quizRoster } from "@/src/domains/quizzes/service";
import { DEFAULT_QUIZ_MINUTES, QUIZ_MINUTES, quizPhase } from "@/src/domains/quizzes/rules";
import {
  addQuizQuestionAction,
  bulkAddQuizQuestionsAction,
  closeQuizAction,
  deleteQuizQuestionAction,
  releaseQuizAction,
} from "../../quizActions";

export const dynamic = "force-dynamic";

const LETTERS = "ABCDEF";

export default async function ClassQuizPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ notice?: string }> }) {
  const me = await enforcePageRole([ROLES.ADMIN, ROLES.TEACHER]);
  const [{ id }, { notice }] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const [[cls], quiz] = await Promise.all([
    db
      .select({ id: classSessions.id, title: classSessions.title, topicTitle: classSessions.topicTitle, startsAt: classSessions.startsAt, batchId: classSessions.batchId, batchName: batches.name })
      .from(classSessions)
      .innerJoin(batches, eq(batches.id, classSessions.batchId))
      .where(eq(classSessions.id, id)),
    quizForSession(id),
  ]);
  if (!cls || !(await canManageBatch(me, cls.batchId))) notFound();

  const [questions, roster] = quiz ? await Promise.all([quizQuestions(quiz.id), quizRoster(quiz)]) : [[], null];
  const phase = quiz ? quizPhase(quiz) : "draft";
  const responses = roster?.responses ?? [];
  const answered = roster?.students.filter((s) => s.response).length ?? 0;
  const classSize = roster?.students.length ?? 0;
  const average = responses.length && questions.length ? responses.reduce((sum, r) => sum + r.correctCount, 0) / responses.length : null;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link href="/dashboard/classes" className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-ink-700 hover:text-ink-900">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Classes
      </Link>
      <PageHeader title="Class quiz" description={`${cls.title} · ${cls.batchName} · ${formatIST(cls.startsAt)}`} />
      {notice && <p role="status" className="rounded-xl bg-forest-50 p-3 text-sm font-medium text-forest-800">{notice}</p>}

      {phase === "live" && quiz?.closesAt && (
        <>
          <AutoRefresh seconds={5} />
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-forest-700 bg-forest-50 p-5">
            <div className="space-y-1">
              <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-forest-800">
                <Radio className="h-4 w-4 animate-pulse" aria-hidden="true" /> Live now
              </p>
              <p className="font-serif text-4xl tabular-nums text-ink-900">
                <Countdown until={quiz.closesAt.toISOString()} /> <span className="text-base text-ink-500">left</span>
              </p>
              <p className="flex items-center gap-1.5 text-sm text-ink-700">
                <Users className="h-4 w-4" aria-hidden="true" /> {answered} of {classSize} {classSize === 1 ? "student has" : "students have"} answered
              </p>
            </div>
            <ConfirmForm action={closeQuizAction} message="Close the quiz now? Students who haven't sent their answers won't be able to.">
              <input type="hidden" name="sessionId" value={cls.id} />
              <SubmitButton variant="outline">Close now</SubmitButton>
            </ConfirmForm>
          </section>
        </>
      )}

      {phase === "closed" && (
        <section className="grid gap-3 sm:grid-cols-3">
          <Stat label="Answered" value={`${answered} / ${classSize}`} />
          <Stat label="Average" value={average === null ? "–" : `${average.toFixed(1)} / ${questions.length}`} />
          <Stat label="Closed" value={formatIST(quiz?.closesAt, { timeStyle: "short" })} />
        </section>
      )}

      {phase === "draft" ? (
        <>
          <DashboardCard title={`Questions (${questions.length})`}>
            {questions.length === 0 ? (
              <p className="text-sm text-ink-500">No questions yet. Add a few below, then release them near the end of class.</p>
            ) : (
              <ol className="space-y-3">
                {questions.map((q, n) => (
                  <li key={q.id} className="rounded-2xl border border-line p-4">
                    <div className="flex items-start justify-between gap-3">
                      <p className="font-medium text-ink-900"><span className="mr-1.5 text-ink-500">{n + 1}.</span>{q.prompt}</p>
                      <ConfirmForm action={deleteQuizQuestionAction} message="Remove this question?">
                        <input type="hidden" name="sessionId" value={cls.id} />
                        <input type="hidden" name="questionId" value={q.id} />
                        <button type="submit" aria-label={`Remove question ${n + 1}`} className="grid h-10 w-10 place-items-center rounded-full text-ink-500 hover:bg-rose-100 hover:text-rose-600">
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </ConfirmForm>
                    </div>
                    <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
                      {q.options.map((o, i) => (
                        <li key={o.id} className={o.id === q.correctOptionId ? "font-semibold text-forest-800" : "text-ink-700"}>
                          {LETTERS[i]}) {o.text} {o.id === q.correctOptionId && "✓"}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ol>
            )}
          </DashboardCard>

          {questions.length > 0 && (
            <DashboardCard title="Release to students">
              <form action={releaseQuizAction} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="sessionId" value={cls.id} />
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-ink-500">Time to answer</span>
                  <select name="minutes" defaultValue={DEFAULT_QUIZ_MINUTES} className="min-h-11 rounded-xl border border-line bg-white px-4 text-sm text-ink-900">
                    {QUIZ_MINUTES.map((m) => <option key={m} value={m}>{m} minutes</option>)}
                  </select>
                </label>
                <SubmitButton>Release now</SubmitButton>
              </form>
              <p className="mt-3 text-sm text-ink-500">
                Everyone in {cls.batchName} sees it straight away on their dashboard and on My classes. Questions can’t be changed after release.
              </p>
            </DashboardCard>
          )}

          <DashboardCard title="Add a question">
            <QuestionForm action={addQuizQuestionAction} testId={cls.id} ownerName="sessionId" withImage={false} />
            <details className="mt-6 border-t border-line pt-4">
              <summary className="cursor-pointer text-sm font-semibold text-forest-800">Paste several at once</summary>
              <div className="mt-3">
                <BulkPasteForm action={bulkAddQuizQuestionsAction} testId={cls.id} ownerName="sessionId" />
              </div>
            </details>
          </DashboardCard>
        </>
      ) : (
        <>
          <DashboardCard title="How the class answered">
            <QuestionBreakdown questions={questions} responses={responses} />
          </DashboardCard>
          {roster && (
            <DashboardCard title="Students">
              <ul className="divide-y divide-line">
                {roster.students.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span className="text-ink-900">{s.name}</span>
                    {s.response ? (
                      <span className="font-semibold tabular-nums text-ink-900">{s.response.correctCount} / {questions.length}</span>
                    ) : (
                      <span className="text-ink-500">{phase === "live" ? "Not yet" : "Didn’t answer"}</span>
                    )}
                  </li>
                ))}
              </ul>
            </DashboardCard>
          )}
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-4">
      <p className="text-xs font-semibold uppercase tracking-wider text-ink-500">{label}</p>
      <p className="mt-1 font-serif text-2xl tabular-nums text-ink-900">{value}</p>
    </div>
  );
}
