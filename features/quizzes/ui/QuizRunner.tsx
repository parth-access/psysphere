"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { AlertCircle, CheckCircle2, Loader2, Timer } from "lucide-react";
import { cn } from "@/lib/utils";
import { submitQuizAction } from "@/app/dashboard/quiz/actions";
import { Countdown } from "./Countdown";
import { WatchQuizClose } from "./WatchQuizClose";

/** What a student sees of a question while the quiz is open: no right answer, no explanation. */
export type OpenQuestion = { id: string; prompt: string; options: { id: string; text: string }[] };

const LETTERS = "ABCDEF";

function readDraft(key: string): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

/**
 * All questions on one page, answered with a tap and kept on the device as they go,
 * so a reload or a dropped connection loses nothing. Sent once, by the student or when time runs out.
 */
export function QuizRunner({ quizId, closesAt, questions }: { quizId: string; closesAt: string; questions: OpenQuestion[] }) {
  const key = `class-quiz:${quizId}`;
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [sending, startSending] = useTransition();
  const loaded = useRef(false);

  // Bring back answers from an earlier visit. Runs after hydration so server and device markup match.
  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    const draft = readDraft(key);
    if (Object.keys(draft).length) setAnswers(draft); // eslint-disable-line react-hooks/set-state-in-effect
  }, [key]);

  const pick = (questionId: string, optionId: string) => {
    setConfirming(false);
    setAnswers((prev) => {
      const next = { ...prev, [questionId]: optionId };
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const answersRef = useRef(answers);
  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  const send = useCallback(() => {
    setError(null);
    startSending(async () => {
      // Without this, a dropped connection would replace the quiz with an error page.
      const result = await submitQuizAction({ quizId, answers: answersRef.current }).catch(() => ({
        error: "Your answers didn’t send. Check your connection and press Send answers again.",
      }));
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setSent(true);
      try {
        localStorage.removeItem(key);
      } catch {}
      // No refresh needed: the action revalidates this page, and the new page comes back in the same response.
    });
  }, [quizId, key]);

  const done = Object.keys(answers).length;
  const left = questions.length - done;

  if (sent) {
    return (
      <div role="status" className="rounded-2xl border border-forest-700 bg-forest-50 p-6 text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-forest-800" aria-hidden="true" />
        <p className="mt-2 font-serif text-2xl text-ink-900">Answers sent</p>
        <p className="mt-1 text-sm text-ink-700">You’ll see the right answers when the quiz closes.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <WatchQuizClose quizId={quizId} onClose={send} />
      <div className="sticky top-16 z-10 -mx-4 flex items-center justify-between gap-3 border-b border-line bg-paper/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-2xl sm:border lg:top-0">
        <p className="flex items-center gap-2 font-semibold text-ink-900">
          <Timer className="h-4 w-4 text-forest-800" aria-hidden="true" />
          <Countdown until={closesAt} onEnd={send} className="tabular-nums" />
        </p>
        <p className="text-sm text-ink-500">
          {done} of {questions.length} answered
        </p>
      </div>

      <ol className="space-y-4">
        {questions.map((q, n) => (
          <li key={q.id} className="rounded-2xl border border-line bg-white p-4 sm:p-5">
            <fieldset>
              <legend className="font-medium text-ink-900">
                <span className="mr-1.5 text-ink-500">{n + 1}.</span>
                {q.prompt}
              </legend>
              <div className="mt-3 space-y-2">
                {q.options.map((o, i) => {
                  const chosen = answers[q.id] === o.id;
                  return (
                    <label
                      key={o.id}
                      className={cn(
                        "flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-sm transition-colors",
                        chosen ? "border-forest-700 bg-forest-50 text-ink-900" : "border-line text-ink-700 hover:bg-paper"
                      )}
                    >
                      <input
                        type="radio"
                        name={q.id}
                        value={o.id}
                        checked={chosen}
                        onChange={() => pick(q.id, o.id)}
                        disabled={sending}
                        className="sr-only"
                      />
                      <span
                        aria-hidden="true"
                        className={cn(
                          "grid h-7 w-7 shrink-0 place-items-center rounded-full border text-xs font-bold",
                          chosen ? "border-forest-800 bg-forest-800 text-paper" : "border-line text-ink-500"
                        )}
                      >
                        {LETTERS[i]}
                      </span>
                      {o.text}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </li>
        ))}
      </ol>

      {error && (
        <p role="alert" className="flex items-center gap-2 rounded-xl bg-rose-100 p-3 text-sm font-medium text-rose-600">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" /> {error}
        </p>
      )}
      {confirming && left > 0 && (
        <p role="status" className="rounded-xl bg-gold-100 p-3 text-sm font-medium text-gold-700">
          {left} question{left === 1 ? " is" : "s are"} still unanswered. Send anyway?
        </p>
      )}
      <button
        type="button"
        disabled={sending}
        onClick={() => (left > 0 && !confirming ? setConfirming(true) : send())}
        className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-forest-800 px-6 text-base font-semibold text-paper hover:bg-forest-900 disabled:opacity-60"
      >
        {sending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {sending ? "Sending…" : confirming && left > 0 ? "Send anyway" : "Send answers"}
      </button>
    </div>
  );
}
