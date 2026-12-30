import { formatDay, istDateInput } from "@/lib/ids";
import { cn } from "@/lib/utils";

/** When the next fee is due: red once it's late, yellow in the last week. */
export function DueBadge({ paidUntil }: { paidUntil: string | null }) {
  const now = new Date();
  const today = istDateInput(now);
  const nextWeek = istDateInput(new Date(now.getTime() + 7 * 86_400_000));
  const [text, tone] = !paidUntil
    ? ["No due date", "bg-paper-deep text-ink-700"]
    : paidUntil < today
      ? [`Fee overdue since ${formatDay(paidUntil)}`, "bg-rose-100 text-rose-600"]
      : [`Next fee due ${formatDay(paidUntil)}`, paidUntil <= nextWeek ? "bg-marigold-100 text-gold-700" : "bg-sage-100 text-sage-600"];
  return <span className={cn("inline-block rounded-full px-2.5 py-1 text-xs font-semibold", tone)}>{text}</span>;
}
