import Link from "next/link";
import { redirect } from "next/navigation";
import { asc } from "drizzle-orm";
import { Inbox, Plus } from "lucide-react";
import { db } from "@/db";
import { batches } from "@/db/schema/core/batches";
import { searchFrom } from "@/db/search";
import { DashboardCard } from "@/features/dashboard/ui/DashboardCard";
import { DataTable } from "@/features/dashboard/ui/DataTable";
import { EmptyState } from "@/features/dashboard/ui/EmptyState";
import { PageHeader } from "@/features/dashboard/ui/PageHeader";
import { PAGE_SIZE, Pager, pageFrom } from "@/features/dashboard/ui/Pager";
import { SearchForm } from "@/features/dashboard/ui/SearchForm";
import { fieldClass } from "@/features/shared/ui/FormField";
import { isUuid } from "@/lib/ids";
import { enforcePageRole } from "@/server/authorization/requireRole";
import { ROLES } from "@/server/authorization/roles";
import { studentRepository } from "@/src/domains/users/repository";

export const dynamic = "force-dynamic";

const PATH = "/dashboard/students";

export default async function StudentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await enforcePageRole([ROLES.ADMIN]);
  const sp = await searchParams;
  const page = pageFrom(sp.page);
  const q = searchFrom(sp.q);
  const batchId = isUuid(sp.batch) ? sp.batch : "";
  const account = sp.account === "on" || sp.account === "off" ? sp.account : "";
  const [{ rows, total }, batchList] = await Promise.all([
    studentRepository.findStudents(page, PAGE_SIZE, { q, batchId: batchId || undefined, isActive: account ? account === "on" : undefined }),
    db.select({ id: batches.id, name: batches.name }).from(batches).orderBy(asc(batches.name)),
  ]);
  if (page > 1 && rows.length === 0) redirect(PATH);
  const filtered = !!(q || batchId || account);
  type Row = (typeof rows)[number];

  const columns = [
    {
      header: "Student",
      cell: (s: Row) => (
        <>
          <Link href={`${PATH}/${s.id}`} className="font-semibold text-ink-900 underline-offset-2 hover:underline">{s.fullName}</Link>
          {!s.isActive && <span className="ml-2 rounded-full bg-paper-deep px-2 py-0.5 text-xs font-semibold text-ink-700">Switched off</span>}
          <p className="text-ink-500">{s.email}</p>
        </>
      ),
    },
    { header: "Phone", cell: (s: Row) => s.phone ?? "–", className: "whitespace-nowrap text-ink-500" },
    { header: "Admission No.", cell: (s: Row) => s.admissionNumber ?? "–", className: "whitespace-nowrap text-ink-500 font-mono text-xs" },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Students"
        description="Everyone with a student account."
        action={
          <Link href={`${PATH}/new`} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-forest-800 px-4 text-sm font-semibold text-paper hover:bg-forest-900">
            <Plus className="h-4 w-4" aria-hidden="true" /> Add a student
          </Link>
        }
      />
      <SearchForm path={PATH} q={q} label="Name, email, phone or admission number" filtered={filtered}>
        <select name="batch" defaultValue={batchId} aria-label="Batch" className={`${fieldClass} sm:w-52`}>
          <option value="">All batches</option>
          {batchList.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <select name="account" defaultValue={account} aria-label="Account" className={`${fieldClass} sm:w-44`}>
          <option value="">On and off</option>
          <option value="on">Account on</option>
          <option value="off">Switched off</option>
        </select>
      </SearchForm>
      <DashboardCard title={filtered ? `${total} found` : undefined}>
        <DataTable
          data={rows}
          columns={columns}
          emptyState={
            filtered ? "No students match." : <EmptyState icon={<Inbox />} title="No students yet" description="Students appear here once they pay, or when you add them." />
          }
        />
      </DashboardCard>
      <Pager path={PATH} page={page} total={total} keep={{ q, batch: batchId, account }} />
    </div>
  );
}
