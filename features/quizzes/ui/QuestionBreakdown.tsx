import { CheckCircle2, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import type { TestOption } from "@/db/schema/academic/tests";

type Question = { id: string; prompt: string; options: TestOption[]; correctOptionId: string; explanation: string | null };

const LETTERS = "ABCDEF";

/**
 * Each question with how the class answered it. With `mine`, the student's own pick is marked too.
 * Bars show the share of everyone who sent answers, so skipped questions show as the gap.
 */
export function QuestionBreakdown({
  questions,
  responses,
  mine,
}: {
  questions: Question[];
  responses: { answers: Record<string, string> }[];
  mine?: Record<string, string>;
}) {
  const total = responses.length;
  return (
    <ol className="space-y-4">
      {questions.map((q, n) => {
        const counts = new Map<string, number>();
        for (const r of responses) {
          const a = r.answers[q.id];
          if (a) counts.set(a, (counts.get(a) ?? 0) + 1);
        }
        const right = counts.get(q.correctOptionId) ?? 0;
        const pick = mine?.[q.id];
        return (
          <li key={q.id} className="rounded-2xl border border-line bg-white p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <p className="font-medium text-ink-900">
                <span className="mr-1.5 text-ink-500">{n + 1}.</span>
                {q.prompt}
              </p>
              {total > 0 && (
                <span className="shrink-0 rounded-full bg-paper-deep px-2.5 py-1 text-xs font-semibold text-ink-700">
                  {Math.round((right / total) * 100)}% right
                </span>
              )}
            </div>
            {mine && !pick && <p className="mt-1 text-xs font-semibold text-gold-700">You skipped this one.</p>}
            <ul className="mt-3 space-y-1.5">
              {q.options.map((o, i) => {
                const isRight = o.id === q.correctOptionId;
                const isMine = pick === o.id;
                const share = total ? (counts.get(o.id) ?? 0) / total : 0;
                return (
                  <li
                    key={o.id}
                    className={cn(
                      "relative overflow-hidden rounded-xl border px-3 py-2 text-sm",
                      isRight ? "border-forest-700 text-ink-900" : isMine ? "border-rose-600/50 text-ink-900" : "border-line text-ink-700"
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn("absolute inset-y-0 left-0", isRight ? "bg-forest-50" : "bg-paper-deep/70")}
                      style={{ width: `${share * 100}%` }}
                    />
                    <span className="relative flex items-center gap-2">
                      <span className="w-4 font-bold text-ink-500">{LETTERS[i]}</span>
                      <span className="min-w-0 flex-1">{o.text}</span>
                      {isRight && <CheckCircle2 className="h-4 w-4 shrink-0 text-forest-800" aria-label="Right answer" />}
                      {isMine && !isRight && <XCircle className="h-4 w-4 shrink-0 text-rose-600" aria-label="Your answer" />}
                      {isMine && <span className="text-xs font-semibold text-ink-500">You</span>}
                      {total > 0 && <span className="w-9 text-right text-xs tabular-nums text-ink-500">{counts.get(o.id) ?? 0}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
            {q.explanation && <p className="mt-3 rounded-xl bg-paper p-3 text-sm text-ink-700">{q.explanation}</p>}
          </li>
        );
      })}
    </ol>
  );
}
