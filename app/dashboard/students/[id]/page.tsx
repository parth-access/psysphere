import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AccountSwitch } from "@/features/dashboard/ui/AccountSwitch";
import { DashboardCard } from "@/features/dashboard/ui/DashboardCard";
import { DueBadge } from "@/features/dashboard/ui/DueBadge";
import { PaymentFields } from "@/features/dashboard/ui/PaymentFields";
import { StatCard } from "@/features/dashboard/ui/StatCard";
import { ActionForm } from "@/features/shared/ui/ActionForm";
import { FormField, fieldClass } from "@/features/shared/ui/FormField";
import { formatIST, isUuid, istDateInput } from "@/lib/ids";
import { enforcePageRole } from "@/server/authorization/requireRole";
import { ROLES } from "@/server/authorization/roles";
import { paymentLabel } from "@/src/domains/joining/plans";
import { studentRecord } from "@/src/domains/users/studentRecord";
import { changeStudentEmailAction, recordRenewalAction, setDueDateAction, updateStudentAction } from "../actions";

export const dynamic = "force-dynamic";

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const day = (d: Date | null) => formatIST(d, { dateStyle: "medium" });
const summary = "cursor-pointer text-sm font-semibold text-ink-900";

export default async function StudentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ added?: string }> }) {
  await enforcePageRole([ROLES.ADMIN]);
  const { id } = await params;
  const { added } = await searchParams;
  const record = isUuid(id) ? await studentRecord(id) : null;
  if (!record) notFound();
  const { p, sp, places, attendance: att, marks, payments } = record;
  const today = istDateInput(new Date());
  const current = places.filter((x) => x.e.status === "active");
  const left = places.filter((x) => x.e.status !== "active");
  // An excused class counts neither for nor against them.
  const counted = att.marked - att.excused;
  const paid = payments.reduce((sum, { r }) => sum + r.amountInr - (r.refundedInr ?? 0), 0);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <Link href="/dashboard/students" className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-500 hover:text-ink-900">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All students
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-serif text-3xl text-ink-900">{p.fullName}</h1>
          <p className="break-words text-sm text-ink-500">
            {[sp?.admissionNumber, p.email, p.phone, `joined ${day(p.createdAt)}`].filter(Boolean).join(" · ")}
          </p>
          {!p.isActive && <p className="mt-2 inline-block rounded-full bg-rose-100 px-3 py-1 text-sm font-semibold text-rose-600">Account switched off: they can’t log in</p>}
        </div>
        <AccountSwitch id={p.id} name={p.fullName} isActive={p.isActive} />
      </div>

      {added && (
        <p role="status" className="rounded-xl bg-sage-100 px-4 py-3 text-sm font-medium text-sage-600">
          {added === "emailed"
            ? "Student added. We’ve emailed them a link to set their password."
            : "Student added, but the email didn’t go. Ask them to use “Forgot password” on the log-in page."}
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Attendance" value={counted ? `${Math.round((att.present / counted) * 100)}%` : "–"} hint={counted ? `${att.present} of ${counted} classes` : "No classes marked yet"} />
        <StatCard label="Batches" value={current.length} hint={current.map((x) => x.batchName).join(", ") || "Not in a batch"} />
        <StatCard label="Paid in total" value={inr(paid)} hint={`${payments.length} payment${payments.length === 1 ? "" : "s"}`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {current.length === 0 && (
            <DashboardCard title="Batches">
              <p className="text-sm text-ink-500">Not in a batch now. Open a <Link href="/dashboard/batches" className="font-semibold text-ink-900 underline">batch</Link> to put them in it, or <Link href="/dashboard/students/new" className="font-semibold text-ink-900 underline">add them with a payment</Link>.</p>
            </DashboardCard>
          )}
          {current.map((x) => (
            <DashboardCard key={x.e.id} title={x.batchName} action={<DueBadge paidUntil={x.e.paidUntil} />}>
              <div className="space-y-4">
                <p className="text-sm text-ink-500">
                  In this batch since {day(x.e.enrolledAt)}. <Link href={`/dashboard/batches/${x.batchId}`} className="font-semibold text-ink-900 underline">Open batch</Link>
                </p>
                {x.running ? (
                  <details className="rounded-xl border border-line p-4">
                    <summary className={summary}>Record a payment</summary>
                    <ActionForm action={recordRenewalAction} submit="Save payment" clear className="mt-4 space-y-4">
                      <input type="hidden" name="enrollmentId" value={x.e.id} />
                      <PaymentFields classLevel={x.classLevel} today={today} />
                      <p className="text-[13px] text-ink-500">The plan’s time is added from the current due date, and the student gets an email.</p>
                    </ActionForm>
                  </details>
                ) : (
                  <p className="text-sm text-ink-500">This batch is closed.</p>
                )}
                <details className="rounded-xl border border-line p-4">
                  <summary className={summary}>Change the due date</summary>
                  <ActionForm action={setDueDateAction} submit="Save date" tone="plain" className="mt-4 space-y-4">
                    <input type="hidden" name="enrollmentId" value={x.e.id} />
                    <FormField label="Next fee due" hint="Leave empty for no due date.">
                      <input key={x.e.paidUntil} name="paidUntil" type="date" defaultValue={x.e.paidUntil ?? ""} className={fieldClass} />
                    </FormField>
                  </ActionForm>
                </details>
              </div>
            </DashboardCard>
          ))}

          <DashboardCard title="Marks">
            {marks.length === 0 ? <p className="text-sm text-ink-500">No marks yet.</p> : (
              <ul className="divide-y divide-line">
                {marks.map((m) => (
                  <li key={`${m.kind}-${m.id}-${m.at?.getTime()}`} className="flex items-center justify-between gap-4 py-3">
                    <div className="min-w-0">
                      <Link href={m.href} className="font-medium text-ink-900 underline-offset-2 hover:underline">{m.title}</Link>
                      <p className="text-sm text-ink-500">{m.kind} · {day(m.at)}</p>
                    </div>
                    <span className="shrink-0 font-semibold tabular-nums text-ink-900">{m.marks} / {m.max}</span>
                  </li>
                ))}
              </ul>
            )}
          </DashboardCard>

          <DashboardCard title="Payments">
            {payments.length === 0 ? <p className="text-sm text-ink-500">No payments yet.</p> : (
              <ul className="divide-y divide-line">
                {payments.map(({ r, batchName }) => (
                  <li key={r.id} className="flex items-center justify-between gap-4 py-3">
                    <div className="min-w-0">
                      <p className="font-medium text-ink-900">{r.planName}</p>
                      <p className="break-words text-sm text-ink-500">{[batchName, day(r.paidAt), paymentLabel(r), r.refundedInr && `${inr(r.refundedInr)} refunded`].filter(Boolean).join(" · ")}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-semibold tabular-nums text-ink-900">{inr(r.amountInr)}</p>
                      <Link href={`/dashboard/my-payments/${r.id}`} className="text-sm font-semibold text-ink-900 underline">Receipt</Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </DashboardCard>
        </div>

        <div className="space-y-6">
          <DashboardCard title="Details">
            <ActionForm action={updateStudentAction} submit="Save details">
              <input type="hidden" name="studentId" value={p.id} />
              <FormField label="Full name"><input name="fullName" required maxLength={100} defaultValue={p.fullName} className={fieldClass} /></FormField>
              <FormField label="Phone"><input name="phone" type="tel" defaultValue={p.phone ?? ""} className={fieldClass} /></FormField>
              <FormField label="Parent’s name"><input name="guardianName" maxLength={100} defaultValue={sp?.guardianName ?? ""} className={fieldClass} /></FormField>
              <FormField label="Parent’s phone"><input name="guardianPhone" type="tel" defaultValue={sp?.guardianPhone ?? ""} className={fieldClass} /></FormField>
              <FormField label="Parent’s email" hint="Weekly reports go here. Empty means the student gets them."><input name="guardianEmail" type="email" defaultValue={sp?.guardianEmail ?? ""} className={fieldClass} /></FormField>
              <FormField label="Notes" hint="Only admins see these."><textarea name="notes" rows={4} maxLength={5000} defaultValue={sp?.notes ?? ""} className={fieldClass} /></FormField>
            </ActionForm>
          </DashboardCard>
          <DashboardCard title="Login email">
            <ActionForm action={changeStudentEmailAction} submit="Send confirmation" tone="plain">
              <input type="hidden" name="studentId" value={p.id} />
              <FormField label="New email" hint={`Now ${p.email}. It changes once they open the link we send to the new address.`}>
                <input name="email" type="email" required className={fieldClass} />
              </FormField>
            </ActionForm>
          </DashboardCard>
          {left.length > 0 && (
            <DashboardCard title="Earlier batches">
              <ul className="space-y-2 text-sm text-ink-500">
                {left.map((x) => <li key={x.e.id}><span className="font-medium text-ink-900">{x.batchName}</span> · left {day(x.e.leftAt)}</li>)}
              </ul>
            </DashboardCard>
          )}
        </div>
      </div>
    </div>
  );
}
