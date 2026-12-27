import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { enforcePageRole } from "@/server/authorization/requireRole";
import { ROLES } from "@/server/authorization/roles";
import { visibleBatchIds } from "@/server/authorization/access";
import { getSessionUser } from "@/server/authorization/getProfile";
import { PageHeader } from "@/features/dashboard/ui/PageHeader";
import { Countdown } from "@/features/quizzes/ui/Countdown";
import { WatchQuizClose } from "@/features/quizzes/ui/WatchQuizClose";
import { QuizRunner } from "@/features/quizzes/ui/QuizRunner";
import { QuestionBreakdown } from "@/features/quizzes/ui/QuestionBreakdown";
import { QuizPractice } from "@/features/quizzes/ui/QuizPractice";
import { answersAfterClose, getQuiz, quizQuestions, responseOf } from "@/src/domains/quizzes/service";
import { quizPhase } from "@/src/domains/quizzes/rules";

export const dynamic = "force-dynamic";

export default async function StudentQuizPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, getSessionUser()]);
  if (!user) redirect("/sign-in");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  // One round: the role check, the student's batches and everything the page might show.
  // The login token is read locally, so the student's id is known before any query.
  const [, myBatches, row, questions, mine, everyone] = await Promise.all([
    enforcePageRole([ROLES.STUDENT]),
    visibleBatchIds({ id: user.id, role: "student" }),
    getQuiz(id),
    quizQuestions(id),
    responseOf(id, user.id),
    answersAfterClose(id),
  ]);
  if (!row || (myBatches !== "all" && !myBatches.includes(row.quiz.batchId))) notFound();
  const phase = quizPhase(row.quiz);
  if (phase === "draft" || !row.quiz.closesAt) notFound();

  const header = (
    <>
      <Link href="/dashboard/my-classes" className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-ink-700 hover:text-ink-900">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> My classes
      </Link>
      <PageHeader title="Class quiz" description={`${row.session.title} · ${row.session.topicTitle}`} />
    </>
  );

  if (phase === "live" && !mine) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        {header}
        <QuizRunner
          quizId={row.quiz.id}
          closesAt={row.quiz.closesAt.toISOString()}
          // Only what's needed to answer: the right options and explanations stay on the server until it closes.
          questions={questions.map((q) => ({ id: q.id, prompt: q.prompt, options: q.options }))}
        />
      </div>
    );
  }

  if (phase === "live") {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        {header}
        <WatchQuizClose quizId={row.quiz.id} />
        <div role="status" className="rounded-2xl border border-forest-700 bg-forest-50 p-6 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-forest-800" aria-hidden="true" />
          <p className="mt-2 font-serif text-2xl text-ink-900">Answers sent</p>
          <p className="mt-1 text-sm text-ink-700">
            Right answers show here when the quiz closes in <Countdown until={row.quiz.closesAt.toISOString()} className="font-semibold tabular-nums" />.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      {header}
      <section className="rounded-2xl border border-line bg-white p-5">
        {mine ? (
          <>
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-500">Your score</p>
            <p className="mt-1 font-serif text-4xl tabular-nums text-ink-900">
              {mine.correctCount} <span className="text-xl text-ink-500">/ {questions.length}</span>
            </p>
          </>
        ) : (
          <p className="text-sm text-ink-700">You didn’t answer this quiz. Here are the answers to learn from.</p>
        )}
        <p className="mt-2 text-sm text-ink-500">{everyone.length} student{everyone.length === 1 ? "" : "s"} answered. Bars show how the class split.</p>
      </section>
      {/* After it closes, a student can redo it for practice; that never changes the score above. */}
      <QuizPractice questions={questions.map((q) => ({ id: q.id, prompt: q.prompt, options: q.options, correctOptionId: q.correctOptionId, explanation: q.explanation }))}>
        <QuestionBreakdown questions={questions} responses={everyone} mine={mine?.answers} />
      </QuizPractice>
    </div>
  );
}
