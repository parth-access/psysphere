import { PageHeader } from "@/features/dashboard/ui/PageHeader";
import { DashboardCard } from "@/features/dashboard/ui/DashboardCard";
import { db } from "@/db";
import { batches } from "@/db/schema/core/batches";
import { enrollments } from "@/db/schema/core/enrollments";
import { profiles } from "@/db/schema/core/profiles";
import { eq, and, asc, count, desc } from "drizzle-orm";
import { Users, CalendarClock, Layers, Calendar, GraduationCap, ArrowRight } from "lucide-react";
import { createBatchAction } from "./actions";
import { enforcePageRole } from "@/server/authorization/requireRole";
import { ROLES } from "@/server/authorization/roles";
import Link from "next/link";
import { getSettings } from "@/src/domains/settings/service";
import { ActionForm } from "@/features/shared/ui/ActionForm";
import { FormField, fieldClass } from "@/features/shared/ui/FormField";

export const dynamic = "force-dynamic";

export default async function BatchesPage() {
  const settings = await getSettings();
  await enforcePageRole([ROLES.ADMIN]);

  // Fetch active teachers for the assignment dropdown
  const activeTeachers = await db
    .select({
      id: profiles.id,
      fullName: profiles.fullName,
    })
    .from(profiles)
    .where(and(eq(profiles.role, "teacher"), eq(profiles.isActive, true)));

  // Query batches along with real enrollment aggregates from database and assigned teacher info
  const batchesList = await db
    .select({
      id: batches.id,
      name: batches.name,
      classLevel: batches.classLevel,
      academicYear: batches.academicYear,
      schedule: batches.schedule,
      isActive: batches.isActive,
      teacherName: profiles.fullName,
      studentsCount: count(enrollments.id)
    })
    .from(batches)
    .leftJoin(profiles, eq(batches.teacherId, profiles.id))
    .leftJoin(
      enrollments,
      and(
        eq(batches.id, enrollments.batchId),
        eq(enrollments.status, "active")
      )
    )
    .groupBy(batches.id, profiles.fullName)
    .orderBy(desc(batches.isActive), asc(batches.name));

  return (
    <div className="space-y-8 max-w-7xl mx-auto">
      <PageHeader 
        title="Batches" 
        description="Groups of students, with their teacher, timings and seats."
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Main Batches List */}
        <div className="lg:col-span-2 space-y-6">
          <h2 className="text-lg font-serif text-ink-900 flex items-center gap-2">
            <Layers className="w-5 h-5 text-brand-primary" />
            Batches ({batchesList.length})
          </h2>

          {batchesList.length === 0 ? (
            <div className="text-center py-12 bg-white border border-line rounded-2xl text-ink-500">
              <p className="text-sm font-medium">No batches yet.</p>
              <p className="text-xs text-ink-500 mt-1">Use the form to make your first one.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              {batchesList.map((batch) => (
                <DashboardCard key={batch.id} className="hover:border-brand-primary/20 transition-all hover:shadow-2xs flex flex-col justify-between">
                  <div>
                    <div className="flex justify-between items-start mb-4">
                      <div>
                        <h3 className="font-serif font-bold text-lg text-ink-900">{batch.name}</h3>
                        <span className="inline-block px-2.5 py-0.5 bg-brand-surface border border-brand-primary/10 text-brand-primary text-xs font-semibold rounded-full mt-2 uppercase">
                          {batch.classLevel.replace(/_/g, ' ')}
                        </span>
                      </div>
                    </div>
                    
                    <div className="space-y-3 mt-6">
                      <div className="flex items-center gap-3 text-sm text-ink-700">
                        <GraduationCap className="w-4 h-4 text-ink-500" />
                        <span className="truncate">Teacher: <strong className="font-medium text-ink-900">{batch.teacherName || "Unassigned"}</strong></span>
                      </div>
                      <div className="flex items-center gap-3 text-sm text-ink-700">
                        <Users className="w-4 h-4 text-ink-500" />
                        <span>{batch.studentsCount} {batch.studentsCount === 1 ? "student" : "students"}</span>
                      </div>
                      <div className="flex items-center gap-3 text-sm text-ink-700">
                        <CalendarClock className="w-4 h-4 text-ink-500" />
                        <span className="truncate">Schedule: {batch.schedule || "Not set yet"}</span>
                      </div>
                      <div className="flex items-center gap-3 text-sm text-ink-700">
                        <Calendar className="w-4 h-4 text-ink-500" />
                        <span>Academic Year: {batch.academicYear}</span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-6 pt-4 border-t border-line flex items-center justify-between">
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-md ${batch.isActive ? "text-sage-600 bg-sage-100" : "text-ink-700 bg-paper-deep"}`}>
                      {batch.isActive ? "Running" : "Closed"}
                    </span>
                    <Link 
                      href={`/dashboard/batches/${batch.id}`} 
                      className="text-xs inline-flex items-center gap-1 font-semibold text-brand-primary hover:text-brand-primary-hover transition-colors"
                    >
                      Manage batch
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </DashboardCard>
              ))}
            </div>
          )}
        </div>

        {/* Creation Sidepanel */}
        <div className="space-y-6">
          <DashboardCard title="New batch">
            {activeTeachers.length === 0 ? (
              <div className="text-center py-6 text-sm text-ink-500">
                <p className="font-medium text-gold-700 bg-marigold-100 border border-marigold-100 p-3 rounded-xl">
                  Invite a teacher first. Every batch needs one.
                </p>
              </div>
            ) : (
              <ActionForm action={createBatchAction} submit="Create batch" clear buttonClassName="w-full min-h-11">
                <FormField label="Batch name"><input name="name" required maxLength={100} placeholder="e.g. Class 12 Evening" className={fieldClass} /></FormField>
                <FormField label="Class">
                  <select name="classLevel" required className={fieldClass}>
                    <option value="class_11">Class 11</option>
                    <option value="class_12">Class 12</option>
                  </select>
                </FormField>
                <FormField label="Teacher">
                  <select name="teacherId" required defaultValue="" className={fieldClass}>
                    <option value="" disabled>Choose a teacher</option>
                    {activeTeachers.map((t) => <option key={t.id} value={t.id}>{t.fullName}</option>)}
                  </select>
                </FormField>
                <FormField label="Academic year">
                  <input name="academicYear" required maxLength={20} defaultValue={`${new Date().getFullYear()}-${new Date().getFullYear() + 1}`} className={fieldClass} />
                </FormField>
                <FormField label="Timings"><input name="schedule" maxLength={500} placeholder="e.g. Mon, Wed, Fri at 5:00 PM" className={fieldClass} /></FormField>
                <div className="grid grid-cols-2 gap-3">
                  <FormField label="Seats"><input type="number" name="capacity" min={1} defaultValue={settings.defaultBatchSeats ?? undefined} placeholder="No limit" className={fieldClass} /></FormField>
                  <FormField label="Joining">
                    <select name="joinMode" defaultValue="approval" className={fieldClass}>
                      <option value="approval">Request to join</option>
                      <option value="open">Open: pay and join</option>
                    </select>
                  </FormField>
                </div>
              </ActionForm>
            )}
          </DashboardCard>
        </div>
      </div>
    </div>
  );
}
