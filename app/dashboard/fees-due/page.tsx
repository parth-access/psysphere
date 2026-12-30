import Link from "next/link";
import { DashboardCard } from "@/features/dashboard/ui/DashboardCard";
import { DueBadge } from "@/features/dashboard/ui/DueBadge";
import { PageHeader } from "@/features/dashboard/ui/PageHeader";
import { ActionForm } from "@/features/shared/ui/ActionForm";
import { formatIST } from "@/lib/ids";
import { enforcePageRole } from "@/server/authorization/requireRole";
import { ROLES } from "@/server/authorization/roles";
import { DUE_SOON_DAYS, feesDue, type FeeRow } from "@/src/domains/joining/renewals";
import { remindFeeAction } from "../students/actions";

export const dynamic = "force-dynamic";

function Rows({ rows, empty }: { rows: FeeRow[]; empty: string }) {
  if (rows.length === 0) return <p className="text-sm text-ink-500">{empty}</p>;
  return (
    <ul className="divide-y divide-line">
      {rows.map((r) => (
        <li key={r.enrollmentId} className="flex flex-wrap items-start justify-between gap-4 py-4 first:pt-0 last:pb-0">
          <div className="min-w-0 space-y-1">
            <p className="font-semibold text-ink-900">{r.name}{!r.isActive && <span className="font-normal text-ink-500"> · account switched off</span>}</p>
            <p className="text-sm text-ink-500">{r.batchName} · {r.email}{r.phone && ` · ${r.phone}`}{r.parentPhone && ` · parent ${r.parentPhone}`}</p>
            <DueBadge paidUntil={r.paidUntil} />
            {r.remindedAt && <p className="text-xs text-ink-500">Last reminded {formatIST(r.remindedAt)}</p>}
          </div>
          <div className="flex flex-wrap items-start gap-2">
            {r.paidUntil && (
              <ActionForm action={remindFeeAction} submit="Send reminder" tone="plain" className="space-y-2">
                <input type="hidden" name="enrollmentId" value={r.enrollmentId} />
              </ActionForm>
            )}
            <Link href={`/dashboard/students/${r.studentId}`} className="inline-flex min-h-10 items-center rounded-xl bg-forest-800 px-4 text-sm font-semibold text-paper hover:bg-forest-900">
              {r.paidUntil ? "Record payment" : "Set due date"}
            </Link>
          </div>
        </li>
      ))}
    </ul>
  );
}

export default async function FeesDuePage() {
  await enforcePageRole([ROLES.ADMIN]);
  const due = await feesDue();
  return (
    <div className="space-y-6">
      <PageHeader title="Fees due" description="Students in running batches who need to renew. Late students keep their access until you switch their account off." />
      <DashboardCard title={`Overdue (${due.late.length})`}><Rows rows={due.late} empty="Nobody is late." /></DashboardCard>
      <DashboardCard title={`Due in the next ${DUE_SOON_DAYS} days (${due.soon.length})`}><Rows rows={due.soon} empty="Nothing due this week." /></DashboardCard>
      {due.undated.length > 0 && <DashboardCard title={`No due date (${due.undated.length})`}><Rows rows={due.undated} empty="" /></DashboardCard>}
    </div>
  );
}
