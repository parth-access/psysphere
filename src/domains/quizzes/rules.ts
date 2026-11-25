/** Pure in-class quiz rules. No database access here. */

/** Time limits a teacher can pick when releasing, in minutes. */
export const QUIZ_MINUTES = [2, 3, 5, 10, 15] as const;
export const DEFAULT_QUIZ_MINUTES = 5;
export const MAX_QUIZ_QUESTIONS = 30;

/** Answers sent this long after closing still count, so a slow phone network doesn't lose a student's work. */
export const LATE_GRACE_MS = 15_000;

export type QuizPhase = "draft" | "live" | "closed";

export function quizPhase(q: { releasedAt: Date | null; closesAt: Date | null }, now = new Date()): QuizPhase {
  if (!q.releasedAt || !q.closesAt) return "draft";
  return now < q.closesAt ? "live" : "closed";
}

/** Whether answers sent at `now` are still accepted. */
export function acceptsAnswers(q: { releasedAt: Date | null; closesAt: Date | null }, now = new Date()) {
  return !!q.releasedAt && !!q.closesAt && now.getTime() <= q.closesAt.getTime() + LATE_GRACE_MS;
}

/** Keeps only answers to this quiz's questions with a real option, and counts the right ones. */
export function gradeAnswers(
  questions: { id: string; correctOptionId: string; options: { id: string }[] }[],
  sent: Record<string, unknown>
) {
  const answers: Record<string, string> = {};
  let correct = 0;
  for (const q of questions) {
    const a = sent[q.id];
    if (typeof a !== "string" || !q.options.some((o) => o.id === a)) continue;
    answers[q.id] = a;
    if (a === q.correctOptionId) correct++;
  }
  return { answers, correct };
}

/** Countdown text like "4:05". */
export function clockText(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}
