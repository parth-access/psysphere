"use client";

import { useState } from "react";
import { CheckCircle2, RotateCcw, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { gradeAnswers } from "@/src/domains/quizzes/rules";

type Question = { id: string; prompt: string; options: { id: string; text: string }[]; correctOptionId: string; explanation: string | null };

const LETTERS = "ABCDEF";

/**
 * A closed quiz's results with a "Try again" for practice. A practice round hides the answers, is marked on the
 * device and is never sent anywhere, so the first score stays the one the teacher sees.
 */
export function QuizPractice({ questions, children }: { questions: Question[]; children: React.ReactNode }) {
  const [mode, setMode] = useState<"results" | "practice" | "checked">("results");
  const [answers, setAnswers] = useState<Record<string, string>>({});

  const start = () => {
    setAnswers({});
    setMode("practice");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (mode === "results") {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={start}
          className="inline-flex min-h-11 items-center gap-2 rounded-full border border-forest-700 px-5 text-sm font-semibold text-forest-800 hover:bg-forest-50"
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" /> Try again for practice
        </button>
        {children}
      </div>
    );
  }

  const checked = mode === "checked";
  const { correct } = gradeAnswers(questions, answers);
  const done = Object.keys(answers).length;

  return (
    <div className="space-y-4">
      <div role="status" className="rounded-2xl border border-gold-400 bg-gold-100 p-4 text-sm text-ink-700">
        {checked ? (
          <>
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-500">Practice score</p>
            <p className="mt-1 font-serif text-3xl tabular-nums text-ink-900">
              {correct} <span className="text-lg text-ink-500">/ {questions.length}</span>
            </p>
            <p className="mt-1">Practice only. Your first score stays the one your teacher sees.</p>
          </>
        ) : (
          <p>Practice round: answers are hidden until you check. This doesn’t change your score.</p>
        )}
      </div>

      <ol className="space-y-4">
        {questions.map((q, n) => {
          const pick = answers[q.id];
          return (
            <li key={q.id} className="rounded-2xl border border-line bg-white p-4 sm:p-5">
              <fieldset disabled={checked}>
                <legend className="font-medium text-ink-900">
                  <span className="mr-1.5 text-ink-500">{n + 1}.</span>
                  {q.prompt}
                </legend>
                <div className="mt-3 space-y-2">
                  {q.options.map((o, i) => {
                    const chosen = pick === o.id;
                    const right = o.id === q.correctOptionId;
                    return (
                      <label
                        key={o.id}
                        className={cn(
                          "flex min-h-12 items-center gap-3 rounded-xl border px-3 py-2 text-sm transition-colors",
                          !checked && "cursor-pointer",
                          !checked && (chosen ? "border-forest-700 bg-forest-50 text-ink-900" : "border-line text-ink-700 hover:bg-paper"),
                          checked && right && "border-forest-700 bg-forest-50 font-semibold text-forest-800",
                          checked && chosen && !right && "border-rose-600 bg-rose-100 text-rose-600",
                          checked && !chosen && !right && "border-line text-ink-500"
                        )}
                      >
                        <input
                          type="radio"
                          name={`practice-${q.id}`}
                          value={o.id}
                          checked={chosen}
                          onChange={() => setAnswers((prev) => ({ ...prev, [q.id]: o.id }))}
                          className="sr-only"
                        />
                        <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-current text-xs font-bold">
                          {LETTERS[i]}
                        </span>
                        <span className="flex-1">{o.text}</span>
                        {checked && right && <CheckCircle2 className="h-4 w-4 shrink-0" aria-label="Right answer" />}
                        {checked && chosen && !right && <XCircle className="h-4 w-4 shrink-0" aria-label="Your pick" />}
                      </label>
                    );
                  })}
                </div>
                {checked && !pick && <p className="mt-2 text-sm text-ink-500">You skipped this one.</p>}
                {checked && q.explanation && <p className="mt-3 rounded-xl bg-paper p-3 text-sm text-ink-700">{q.explanation}</p>}
              </fieldset>
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap gap-3">
        {checked ? (
          <>
            <button type="button" onClick={start} className="inline-flex min-h-12 items-center gap-2 rounded-full bg-forest-800 px-6 font-semibold text-paper hover:bg-forest-900">
              <RotateCcw className="h-4 w-4" aria-hidden="true" /> Try again
            </button>
            <button type="button" onClick={() => setMode("results")} className="inline-flex min-h-12 items-center rounded-full border border-line px-6 font-semibold text-ink-700 hover:bg-paper">
              Back to class results
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={done === 0}
              onClick={() => {
                setMode("checked");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="inline-flex min-h-12 items-center rounded-full bg-forest-800 px-6 font-semibold text-paper hover:bg-forest-900 disabled:opacity-50"
            >
              Check answers ({done} of {questions.length})
            </button>
            <button type="button" onClick={() => setMode("results")} className="inline-flex min-h-12 items-center rounded-full border border-line px-6 font-semibold text-ink-700 hover:bg-paper">
              Cancel
            </button>
          </>
        )}
      </div>
    </div>
  );
}
