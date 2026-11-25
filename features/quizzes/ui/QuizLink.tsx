import Link from "next/link";
import { ListChecks, Radio } from "lucide-react";
import { cn } from "@/lib/utils";
import { quizPhase } from "@/src/domains/quizzes/rules";
import type { TeacherQuizSummary } from "@/src/domains/quizzes/service";

/** The teacher's way into a class's quiz, saying where it stands. */
export function QuizLink({ sessionId, quiz }: { sessionId: string; quiz?: TeacherQuizSummary }) {
  const phase = quiz ? quizPhase(quiz) : "draft";
  const answered = `${quiz?.responses ?? 0} answered`;
  const text =
    phase === "live" ? `Quiz live · ${answered}`
    : phase === "closed" ? `Quiz results · ${answered}`
    : quiz?.questions ? `Quiz ready · ${quiz.questions} question${quiz.questions === 1 ? "" : "s"}`
    : "Add class quiz";
  return (
    <Link
      href={`/dashboard/classes/${sessionId}/quiz`}
      className={cn(
        "inline-flex min-h-10 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border px-4 text-xs font-bold transition-colors sm:w-auto",
        phase === "live" ? "border-forest-700 bg-forest-50 text-forest-800 hover:bg-forest-100" : "border-line bg-white text-ink-700 hover:bg-paper"
      )}
    >
      {phase === "live" ? <Radio className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" /> : <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />}
      {text}
    </Link>
  );
}
