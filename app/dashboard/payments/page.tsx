import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/features/dashboard/ui/PageHeader";
import { DashboardCard } from "@/features/dashboard/ui/DashboardCard";
import { StatCard } from "@/features/dashboard/ui/StatCard";
import { PAGE_SIZE, Pager, pageFrom } from "@/features/dashboard/ui/Pager";
import { enforcePageRole } from "@/server/authorization/requireRole";
import { ROLES } from "@/server/authorization/roles";
import { countPayments, listPaymentsPage, paymentsByMonth } from "@/src/domains/joining/payments";
import { paymentLabel } from "@/src/domains/joining/plans";
import { searchFrom } from "@/db/search";
import { SearchForm } from "@/features/dashboard/ui/SearchForm";
import { formatIST } from "@/lib/ids";

export const dynamic = "force-dynamic";
const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
/** "2026-12" in Indian time, matching paymentsByMonth. */
const monthKey = (d: Date | null) => d?.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit" }) ?? null;
const monthName = (key: string | null) => (key ? new Date(`${key}-01T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", month: "long", year: "numeric" }) : "Unknown");

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string }> }) {
  await enforcePageRole([ROLES.ADMIN]);
  const sp = await searchParams;
  const page = pageFrom(sp.page);
  const q = searchFrom(sp.q);
  const [rows, months, found] = await Promise.all([listPaymentsPage(page, PAGE_SIZE, q), paymentsByMonth(), countPayments(q)]);
  if (page > 1 && rows.length === 0) redirect("/dashboard/payments");
  // Totals cover every payment, not only the ones on this page.
  const received = new Map(months.map((m) => [m.month, m.amountInr]));
  const total = months.reduce((s, m) => s + m.amountInr, 0);
  const payments = months.reduce((s, m) => s + m.payments, 0);
  const thisMonth = monthKey(new Date());

  const byMonth = new Map<string | null, typeof rows>();
  for (const x of rows) {
    const k = monthKey(x.r.paidAt);
    byMonth.set(k, [...(byMonth.get(k) ?? []), x]);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payments"
        description="Every fee paid online or recorded by you. Totals are after refunds."
        action={<a href="/api/admin/payments" className="inline-flex min-h-11 items-center rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink-900 hover:bg-paper">Download CSV</a>}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label={`Received in ${monthName(thisMonth)}`} value={inr(received.get(thisMonth) ?? 0)} />
        <StatCard label="Received in total" value={inr(total)} />
        <StatCard label="Payments" value={payments} />
      </div>
      <SearchForm path="/dashboard/payments" q={q} label="Name, email, phone or payment ID" />
      {found === 0 ? (
        <DashboardCard><p className="text-sm text-ink-500">{q ? "No payments match." : "No payments yet."}</p></DashboardCard>
      ) : (
        [...byMonth.entries()].map(([month, items]) => (
          <DashboardCard key={month ?? "unknown"} title={q ? monthName(month) : `${monthName(month)} · ${inr(received.get(month) ?? 0)}`}>
            <div className="relative -mx-6 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wider text-ink-500">
                    <th className="px-6 py-2 font-semibold">Date</th>
                    <th className="px-3 py-2 font-semibold">Student</th>
                    <th className="px-3 py-2 font-semibold">Plan</th>
                    <th className="px-3 py-2 text-right font-semibold">Amount</th>
                    <th className="px-6 py-2 text-right font-semibold"><span className="sr-only">Receipt</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {items.map(({ r, batchName }) => (
                    <tr key={r.id}>
                      <td className="whitespace-nowrap px-6 py-3 text-ink-500">{formatIST(r.paidAt, { dateStyle: "medium" })}</td>
                      <td className="px-3 py-3"><p className="font-semibold text-ink-900">{r.studentName}</p><p className="text-ink-500">{r.email}</p></td>
                      <td className="px-3 py-3 text-ink-500">{r.planName}{r.isRenewal && " (renewal)"}<br />{batchName}<br />{paymentLabel(r)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-semibold text-ink-900 tabular-nums">{inr(r.amountInr)}{r.refundedInr && <p className="font-normal text-rose-600">{inr(r.refundedInr)} refunded</p>}</td>
                      <td className="px-6 py-3 text-right"><Link href={`/dashboard/my-payments/${r.id}`} className="font-semibold text-ink-900 underline">Receipt and refund</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </DashboardCard>
        ))
      )}
      <Pager path="/dashboard/payments" page={page} total={found} keep={{ q }} />
    </div>
  );
}
