import Link from "next/link";
import { ArrowRight, Radio } from "lucide-react";
import { Countdown } from "./Countdown";

/** Open quizzes the student hasn't answered, impossible to miss. Disappears by itself when they close. */
export function LiveQuizBanner({ quizzes }: { quizzes: { id: string; title: string; closesAt: Date | null }[] }) {
  if (quizzes.length === 0) return null;
  return (
    <div className="space-y-2">
      {quizzes.map((q) => (
        <Link
          key={q.id}
          href={`/dashboard/quiz/${q.id}`}
          className="group flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-forest-700 bg-forest-50 p-4 transition-colors hover:bg-forest-100"
        >
          <span className="min-w-0">
            <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-forest-800">
              <Radio className="h-4 w-4 animate-pulse" aria-hidden="true" /> Class quiz is live
            </span>
            <span className="mt-0.5 block font-semibold text-ink-900">{q.title}</span>
            {q.closesAt && (
              <span className="text-sm text-ink-700">
                <Countdown until={q.closesAt.toISOString()} className="font-semibold tabular-nums" /> left
              </span>
            )}
          </span>
          <span className="inline-flex min-h-11 items-center gap-2 rounded-full bg-forest-800 px-5 text-sm font-semibold text-paper group-hover:bg-forest-900">
            Start quiz <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </span>
        </Link>
      ))}
    </div>
  );
}
