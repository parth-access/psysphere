import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { batches } from "@/db/schema/core/batches";
import { joinRequests } from "@/db/schema/core/joinRequests";
import { AddStudentForm } from "@/features/dashboard/ui/AddStudentForm";
import { DashboardCard } from "@/features/dashboard/ui/DashboardCard";
import { PageHeader } from "@/features/dashboard/ui/PageHeader";
import { isUuid, istDateInput } from "@/lib/ids";
import { enforcePageRole } from "@/server/authorization/requireRole";
import { ROLES } from "@/server/authorization/roles";

export const dynamic = "force-dynamic";

export default async function NewStudentPage({ searchParams }: { searchParams: Promise<{ request?: string }> }) {
  await enforcePageRole([ROLES.ADMIN]);
  const { request } = await searchParams;
  const [open, [r]] = await Promise.all([
    db.select({ id: batches.id, name: batches.name, classLevel: batches.classLevel }).from(batches).where(eq(batches.isActive, true)).orderBy(asc(batches.name)),
    isUuid(request) ? db.select().from(joinRequests).where(eq(joinRequests.id, request)) : [],
  ]);
  const start = r && !r.isRenewal && ["pending", "approved", "declined"].includes(r.status) ? r : undefined;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Add a student" description="For a student who paid you directly, not on the website. We make their account and email them a link to set a password." />
      <DashboardCard>
        {open.length === 0 ? (
          <p className="text-sm text-ink-500">There are no running batches. <Link href="/dashboard/batches" className="font-semibold text-ink-900 underline">Make a batch</Link> first.</p>
        ) : (
          <AddStudentForm
            batches={open}
            today={istDateInput(new Date())}
            start={start && {
              requestId: start.id, studentName: start.studentName, email: start.email, phone: start.phone, parentName: start.parentName,
              parentPhone: start.parentPhone, parentEmail: start.parentEmail, batchId: start.batchId, planId: start.planId,
            }}
          />
        )}
      </DashboardCard>
    </div>
  );
}
