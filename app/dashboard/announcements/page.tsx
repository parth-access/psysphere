import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { batches } from "@/db/schema/core/batches";
import { DashboardCard } from "@/features/dashboard/ui/DashboardCard";
import { PageHeader } from "@/features/dashboard/ui/PageHeader";
import { ActionForm } from "@/features/shared/ui/ActionForm";
import { FormField, fieldClass } from "@/features/shared/ui/FormField";
import { PendingButton } from "@/features/shared/ui/PendingButton";
import { ConfirmForm } from "@/features/tests/ui/ConfirmForm";
import { formatIST } from "@/lib/ids";
import { enforcePageRole } from "@/server/authorization/requireRole";
import { ROLES } from "@/server/authorization/roles";
import { listAnnouncements, SHOWN_DAYS } from "@/src/domains/announcements/service";
import { createAnnouncementAction, deleteAnnouncementAction } from "./actions";

export const dynamic = "force-dynamic";
/** Emails to every student take a while. */
export const maxDuration = 300;

export default async function AnnouncementsPage() {
  await enforcePageRole([ROLES.ADMIN]);
  const [posted, running] = await Promise.all([
    listAnnouncements(),
    db.select({ id: batches.id, name: batches.name }).from(batches).where(eq(batches.isActive, true)).orderBy(asc(batches.name)),
  ]);

  return (
    <div className="mx-auto max-w-7xl space-y-8">
      <PageHeader title="Announcements" description={`Notices for your students. Each shows on their dashboard for ${SHOWN_DAYS} days.`} />
      <div className="grid gap-8 lg:grid-cols-3">
        <DashboardCard title="New announcement" className="self-start lg:order-last">
          <ActionForm action={createAnnouncementAction} submit="Post" clear buttonClassName="w-full min-h-11">
            <FormField label="For">
              <select name="batchId" className={fieldClass}>
                <option value="">Every student</option>
                {running.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </FormField>
            <FormField label="Title"><input name="title" required maxLength={120} className={fieldClass} /></FormField>
            <FormField label="Message"><textarea name="body" required rows={6} maxLength={3000} className={fieldClass} /></FormField>
            <label className="flex items-center gap-3 text-sm font-medium text-ink-900">
              <input type="checkbox" name="email" defaultChecked className="h-4 w-4 accent-ink-900" /> Email it to them too
            </label>
          </ActionForm>
        </DashboardCard>
        <div className="lg:col-span-2">
          <DashboardCard title="Posted">
            {posted.length === 0 ? <p className="text-sm text-ink-500">Nothing posted yet.</p> : (
              <ul className="divide-y divide-line">
                {posted.map(({ a, batchName }) => (
                  <li key={a.id} className="flex items-start justify-between gap-4 py-4 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="font-semibold text-ink-900">{a.title}</p>
                      <p className="text-sm text-ink-500">{batchName ?? "Every student"} · {formatIST(a.createdAt)}</p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-sm text-ink-700">{a.body}</p>
                    </div>
                    <ConfirmForm action={deleteAnnouncementAction} message={`Delete “${a.title}”? Students won’t see it on their dashboard. Emails already sent stay sent.`}>
                      <input type="hidden" name="id" value={a.id} />
                      <PendingButton className="min-h-10 rounded-xl border border-line px-3 text-sm font-semibold text-rose-600 hover:bg-rose-100">Delete</PendingButton>
                    </ConfirmForm>
                  </li>
                ))}
              </ul>
            )}
          </DashboardCard>
        </div>
      </div>
    </div>
  );
}
