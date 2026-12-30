import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { batches } from "@/db/schema/core/batches";
import { enrollments } from "@/db/schema/core/enrollments";
import { PageHeader } from "@/features/dashboard/ui/PageHeader";
import { DashboardCard } from "@/features/dashboard/ui/DashboardCard";
import { enforcePageRole } from "@/server/authorization/requireRole";
import { ROLES } from "@/server/authorization/roles";
import { listPayments } from "@/src/domains/joining/payments";
import { allPlans } from "@/src/domains/joining/plans";
import { ActionForm } from "@/features/shared/ui/ActionForm";
import { FormField, fieldClass } from "@/features/shared/ui/FormField";
import { DueBadge } from "@/features/dashboard/ui/DueBadge";
import { renewAction } from "./actions";
import { formatIST } from "@/lib/ids";
import { getSettings, whatsappLink } from "@/src/domains/settings/service";

export const dynamic = "force-dynamic";
const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export default async function MyPaymentsPage({ searchParams }: { searchParams: Promise<{ paid?: string }> }) {
  const me = await enforcePageRole([ROLES.STUDENT]);
  const helpLink = whatsappLink(await getSettings(), "Hi, I have a question about my Saarthi Classes fees.");
  const { paid } = await searchParams;
  const [payments, places] = await Promise.all([
    listPayments({ profileId: me.id, email: me.email }),
    db
      .select({ id: enrollments.id, paidUntil: enrollments.paidUntil, batchName: batches.name, classLevel: batches.classLevel })
      .from(enrollments)
      .innerJoin(batches, eq(batches.id, enrollments.batchId))
      .where(and(eq(enrollments.studentProfileId, me.id), eq(enrollments.status, "active"), eq(batches.isActive, true))),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title="Fees & payments" description="Your plans and receipts." />
      {paid && <p role="status" className="rounded-xl bg-sage-100 px-4 py-3 text-sm font-medium text-sage-600">Payment received. Your plan is renewed.</p>}
      {places.map((x) => (
        <DashboardCard key={x.id} title={x.batchName} action={<DueBadge paidUntil={x.paidUntil} />}>
          <ActionForm action={renewAction} submit="Continue to payment">
            <input type="hidden" name="enrollmentId" value={x.id} />
            <FormField label="Renew your plan" hint={x.paidUntil ? "The new plan starts when your current one ends, so you lose nothing by paying early." : undefined}>
              <select name="planId" required defaultValue="" className={fieldClass}>
                <option value="" disabled>Choose a plan</option>
                {allPlans(x.classLevel).map((p) => <option key={p.id} value={p.id}>{p.name} · {inr(p.amountInr)}</option>)}
              </select>
            </FormField>
          </ActionForm>
        </DashboardCard>
      ))}
      <DashboardCard title="Payments made">
        {payments.length === 0 ? (
          <p className="text-sm text-ink-500">No payments yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {payments.map(({ r, batchName }) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div className="min-w-0">
                  <p className="font-semibold text-ink-900">{r.planName}</p>
                  <p className="text-sm text-ink-500">{batchName} · paid {formatIST(r.paidAt, { dateStyle: "medium" })}{r.refundedInr ? ` · ${inr(r.refundedInr)} refunded` : ""}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-serif text-xl text-ink-900">{inr(r.amountInr)}</span>
                  <Link href={`/dashboard/my-payments/${r.id}`} className="inline-flex min-h-10 items-center rounded-xl border border-line px-4 text-sm font-semibold text-ink-900 hover:bg-paper">Receipt</Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </DashboardCard>
      <p className="text-sm text-ink-500">
        Questions about your fees? <a className="font-semibold text-ink-900 underline" href={helpLink} target="_blank" rel="noopener noreferrer">Message us on WhatsApp</a>.
      </p>
    </div>
  );
}
