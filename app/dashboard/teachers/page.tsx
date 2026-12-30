import { eq } from "drizzle-orm";
import { db } from "@/db";
import { batches } from "@/db/schema/core/batches";
import { AccountSwitch } from "@/features/dashboard/ui/AccountSwitch";
import { DashboardCard } from "@/features/dashboard/ui/DashboardCard";
import { PageHeader } from "@/features/dashboard/ui/PageHeader";
import { ActionForm } from "@/features/shared/ui/ActionForm";
import { FormField, fieldClass } from "@/features/shared/ui/FormField";
import { enforcePageRole } from "@/server/authorization/requireRole";
import { ROLES } from "@/server/authorization/roles";
import { teacherRepository } from "@/src/domains/users/repository";
import { createTeacherAction, resendInviteAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function TeachersPage() {
  await enforcePageRole([ROLES.ADMIN]);
  const [teachers, running] = await Promise.all([
    teacherRepository.findAllTeachers(),
    db.select({ name: batches.name, teacherId: batches.teacherId }).from(batches).where(eq(batches.isActive, true)),
  ]);

  return (
    <div className="mx-auto max-w-7xl space-y-8">
      <PageHeader title="Teachers" description="Who teaches your batches, and who can log in." />
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <DashboardCard title={`Teachers (${teachers.length})`}>
            {teachers.length === 0 ? <p className="text-sm text-ink-500">No teachers yet. Invite your first one.</p> : (
              <ul className="divide-y divide-line">
                {teachers.map((t) => {
                  const teaches = running.filter((b) => b.teacherId === t.id).map((b) => b.name);
                  return (
                    <li key={t.id} className="flex flex-wrap items-start justify-between gap-4 py-4 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <p className="font-semibold text-ink-900">
                          {t.fullName}
                          {!t.isActive && <span className="ml-2 rounded-full bg-paper-deep px-2 py-0.5 text-xs font-semibold text-ink-700">Switched off</span>}
                        </p>
                        <p className="break-words text-sm text-ink-500">{t.email}</p>
                        <p className="text-sm text-ink-500">{teaches.length ? `Teaches ${teaches.join(", ")}` : "No batches"}</p>
                      </div>
                      <div className="flex flex-wrap items-start gap-2">
                        {t.isActive && (
                          <ActionForm action={resendInviteAction} submit="Resend invite" tone="plain" className="space-y-2">
                            <input type="hidden" name="profileId" value={t.id} />
                          </ActionForm>
                        )}
                        <AccountSwitch
                          id={t.id}
                          name={t.fullName}
                          isActive={t.isActive}
                          warning={teaches.length ? `They still teach ${teaches.join(", ")}: choose another teacher there, or new classes can't be scheduled.` : undefined}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </DashboardCard>
        </div>
        <DashboardCard title="Invite a teacher" className="self-start">
          <ActionForm action={createTeacherAction} submit="Send invite" clear buttonClassName="w-full min-h-11">
            <FormField label="Full name"><input name="fullName" required maxLength={100} className={fieldClass} /></FormField>
            <FormField label="Email" hint="We send a link to set a password here."><input type="email" name="email" required className={fieldClass} /></FormField>
          </ActionForm>
        </DashboardCard>
      </div>
    </div>
  );
}
