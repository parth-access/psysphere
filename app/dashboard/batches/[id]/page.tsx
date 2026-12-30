import { PageHeader } from "@/features/dashboard/ui/PageHeader";
import { DashboardCard } from "@/features/dashboard/ui/DashboardCard";
import { StatusBadge } from "@/features/dashboard/ui/StatusBadge";
import { db } from "@/db";
import { batches } from "@/db/schema/core/batches";
import { enrollments } from "@/db/schema/core/enrollments";
import { studentProfiles } from "@/db/schema/core/studentProfiles";
import { profiles } from "@/db/schema/core/profiles";
import { eq, and, asc, count, gt, ne } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/features/shared/ui/ActionForm";
import { FormField, fieldClass } from "@/features/shared/ui/FormField";
import { DueBadge } from "@/features/dashboard/ui/DueBadge";
import { classSessions } from "@/db/schema/academic/classSessions";
import { isUuid } from "@/lib/ids";
import { ArrowLeft, Calendar, GraduationCap, Users, CalendarClock } from "lucide-react";
import { enforcePageRole } from "@/server/authorization/requireRole";
import { ROLES } from "@/server/authorization/roles";
import { enrollStudentAction, removeStudentFromBatchAction, setBatchOpenAction, updateBatchAction, updateBatchJoiningAction } from "../actions";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function BatchDetailsPage({ params }: PageProps) {
  await enforcePageRole([ROLES.ADMIN]);
  const resolvedParams = await params;
  const batchId = resolvedParams.id;
  if (!isUuid(batchId)) notFound();

  // 1. Fetch cohort batch details joined with assigned teacher
  const batchResult = await db
    .select({
      id: batches.id,
      name: batches.name,
      classLevel: batches.classLevel,
      academicYear: batches.academicYear,
      schedule: batches.schedule,
      isActive: batches.isActive,
      teacherId: batches.teacherId,
      teacherName: profiles.fullName,
      capacity: batches.capacity,
      joinMode: batches.joinMode,
      acceptingStudents: batches.acceptingStudents,
    })
    .from(batches)
    .leftJoin(profiles, eq(batches.teacherId, profiles.id))
    .where(eq(batches.id, batchId))
    .limit(1);

  const batch = batchResult[0];

  if (!batch) {
    return (
      <div className="p-8 text-center text-ink-500 max-w-xl mx-auto mt-12 bg-white rounded-2xl border border-line space-y-4">
        <h2 className="text-xl font-bold font-serif text-ink-900">Batch not found</h2>
        <p className="text-sm text-ink-500">It may have been removed.</p>
        <Link 
          href="/dashboard/batches" 
          className="inline-flex items-center gap-2 px-4 py-2 bg-brand-primary text-white rounded-xl text-sm font-semibold hover:bg-brand-primary-hover transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Batches
        </Link>
      </div>
    );
  }

  // 2. Fetch enrolled students in this batch
  const enrolledStudents = await db
    .select({
      enrollmentId: enrollments.id,
      profileId: profiles.id,
      fullName: profiles.fullName,
      email: profiles.email,
      enrolledAt: enrollments.enrolledAt,
      paidUntil: enrollments.paidUntil,
      admissionNumber: studentProfiles.admissionNumber,
    })
    .from(enrollments)
    .innerJoin(studentProfiles, eq(enrollments.studentProfileId, studentProfiles.profileId))
    .innerJoin(profiles, eq(studentProfiles.profileId, profiles.id))
    .where(and(eq(enrollments.batchId, batchId), eq(enrollments.status, "active")))
    .orderBy(asc(profiles.fullName));

  // 3. Fetch all active teachers for the update dropdown
  const activeTeachers = await db
    .select({
      id: profiles.id,
      fullName: profiles.fullName,
    })
    .from(profiles)
    .where(and(eq(profiles.role, "teacher"), eq(profiles.isActive, true)));

  // 4. Fetch all active students who are NOT currently enrolled in this batch
  const allActiveStudents = await db
    .select({
      id: profiles.id,
      fullName: profiles.fullName,
      email: profiles.email,
    })
    .from(profiles)
    .innerJoin(studentProfiles, eq(profiles.id, studentProfiles.profileId))
    .where(and(eq(profiles.role, "student"), eq(profiles.isActive, true)))
    .orderBy(asc(profiles.fullName));

  const [{ upcoming }] = await db
    .select({ upcoming: count() })
    .from(classSessions)
    .where(and(eq(classSessions.batchId, batchId), gt(classSessions.startsAt, new Date()), ne(classSessions.status, "cancelled")));

  const enrolledStudentIdSet = new Set(enrolledStudents.map((s) => s.profileId));
  const availableStudents = allActiveStudents.filter((s) => !enrolledStudentIdSet.has(s.id));

  return (
    <div className="space-y-8 max-w-7xl mx-auto">
      {/* Navigation Top Header */}
      <div className="flex flex-col gap-2">
        <Link 
          href="/dashboard/batches" 
          className="inline-flex items-center gap-1.5 text-sm text-ink-500 hover:text-ink-900 font-medium transition-colors w-fit"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Batches list
        </Link>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mt-2">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-serif font-bold text-ink-900 tracking-tight">{batch.name}</h1>
              <StatusBadge status={batch.isActive ? "active" : "inactive"} />
            </div>
          </div>
        </div>
      </div>

      {/* Details Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Main Enrollment List & Details */}
        <div className="lg:col-span-2 space-y-8">
          
          {/* Cohort Details */}
          <DashboardCard title="Details">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 p-1">
              <div>
                <p className="text-xs text-ink-500 font-semibold uppercase tracking-wider mb-1">Class Level</p>
                <span className="inline-block px-2.5 py-0.5 bg-brand-surface border border-brand-primary/10 text-brand-primary text-xs font-semibold rounded-full uppercase">
                  {batch.classLevel.replace(/_/g, ' ')}
                </span>
              </div>

              <div>
                <p className="text-xs text-ink-500 font-semibold uppercase tracking-wider mb-1">Weekly Schedule</p>
                <div className="flex items-center gap-2 text-sm font-medium text-ink-900">
                  <CalendarClock className="w-4 h-4 text-ink-500" />
                  <span>{batch.schedule || "No schedule set yet"}</span>
                </div>
              </div>

              <div>
                <p className="text-xs text-ink-500 font-semibold uppercase tracking-wider mb-1">Academic Year</p>
                <div className="flex items-center gap-2 text-sm font-medium text-ink-900">
                  <Calendar className="w-4 h-4 text-ink-500" />
                  <span>{batch.academicYear}</span>
                </div>
              </div>

              <div>
                <p className="text-xs text-ink-500 font-semibold uppercase tracking-wider mb-1">Teacher</p>
                <div className="flex items-center gap-2 text-sm font-medium text-ink-900">
                  <GraduationCap className="w-4 h-4 text-ink-500" />
                  <span>{batch.teacherName || "No teacher"}</span>
                </div>
              </div>
            </div>
          </DashboardCard>

          {/* Enrolled Students list */}
          <DashboardCard title={`Students (${enrolledStudents.length})`}>
            {enrolledStudents.length === 0 ? (
              <div className="text-center py-12 text-ink-500">
                <Users className="w-8 h-8 text-ink-300 mx-auto mb-3" />
                <p className="text-sm font-medium">No students in this batch yet.</p>
                <p className="text-xs text-ink-500 mt-1">Students join from the website, or you can add them.</p>
              </div>
            ) : (
              <div className="overflow-x-auto -mx-6">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-line bg-paper/50">
                      <th className="py-3 px-6 text-xs font-bold text-ink-500 uppercase tracking-wider">Student Name</th>
                      <th className="py-3 px-6 text-xs font-bold text-ink-500 uppercase tracking-wider">Admission No.</th>
                      <th className="py-3 px-6 text-xs font-bold text-ink-500 uppercase tracking-wider">Joined and fees</th>
                      <th className="py-3 px-6 text-xs font-bold text-ink-500 uppercase tracking-wider text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {enrolledStudents.map((student) => {
                      const formattedDate = new Date(student.enrolledAt).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata",
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      });

                      return (
                        <tr key={student.profileId} className="hover:bg-paper/30 transition-colors">
                          <td className="py-4 px-6">
                            <div>
                              <Link href={`/dashboard/students/${student.profileId}`} className="text-sm font-semibold text-ink-900 underline-offset-2 hover:underline">{student.fullName}</Link>
                              <p className="text-xs text-ink-500">{student.email}</p>
                            </div>
                          </td>
                          <td className="py-4 px-6 text-sm font-mono text-ink-700">
                            {student.admissionNumber || "Pending"}
                          </td>
                          <td className="py-4 px-6 text-sm text-ink-700">
                            {formattedDate}
                            <span className="mt-1 block"><DueBadge paidUntil={student.paidUntil} /></span>
                          </td>
                          <td className="py-4 px-6 text-right">
                            <ActionForm
                              action={removeStudentFromBatchAction}
                              submit="Remove"
                              tone="danger"
                              confirm={`Remove ${student.fullName} from ${batch.name}? They lose its classes, files and tests until you put them back.`}
                              className="inline-block space-y-2"
                            >
                              <input type="hidden" name="enrollmentId" value={student.enrollmentId} />
                            </ActionForm>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </DashboardCard>

        </div>

        {/* Sidebar Cohort Administration Tools */}
        <div className="space-y-8">
          
          <DashboardCard title="Edit batch">
            <ActionForm action={updateBatchAction} submit="Save changes">
              <input type="hidden" name="batchId" value={batchId} />
              <FormField label="Batch name"><input name="name" required maxLength={100} defaultValue={batch.name} className={fieldClass} /></FormField>
              <FormField label="Timings"><input name="schedule" maxLength={500} defaultValue={batch.schedule ?? ""} placeholder="e.g. Mon, Wed, Fri at 5:00 PM" className={fieldClass} /></FormField>
              <FormField label="Academic year"><input name="academicYear" required maxLength={20} defaultValue={batch.academicYear} className={fieldClass} /></FormField>
              <FormField label="Teacher">
                <select name="teacherId" required defaultValue={activeTeachers.some((t) => t.id === batch.teacherId) ? batch.teacherId! : ""} className={fieldClass}>
                  <option value="" disabled>Choose a teacher</option>
                  {activeTeachers.map((t) => <option key={t.id} value={t.id}>{t.fullName}</option>)}
                </select>
              </FormField>
            </ActionForm>
          </DashboardCard>

          {batch.isActive && (
            <DashboardCard title="Put a student in this batch">
              {availableStudents.length === 0 ? (
                <p className="text-sm text-ink-500">Every student is already in this batch.</p>
              ) : (
                <ActionForm action={enrollStudentAction} submit="Add to batch" clear>
                  <input type="hidden" name="batchId" value={batchId} />
                  <FormField label="Student" hint="For someone who already has an account. No payment is recorded.">
                    <select name="studentProfileId" required defaultValue="" className={fieldClass}>
                      <option value="" disabled>Choose a student</option>
                      {availableStudents.map((st) => <option key={st.id} value={st.id}>{st.fullName} ({st.email})</option>)}
                    </select>
                  </FormField>
                </ActionForm>
              )}
            </DashboardCard>
          )}

          {batch.isActive && (
            <DashboardCard title="Joining from the website">
              <ActionForm action={updateBatchJoiningAction} submit="Save joining settings">
                <input type="hidden" name="batchId" value={batchId} />
                <label className="flex items-center gap-3 text-sm font-medium text-ink-900">
                  <input type="checkbox" name="acceptingStudents" defaultChecked={batch.acceptingStudents} className="h-4 w-4 accent-ink-900" />
                  Show this batch on the Join page
                </label>
                <FormField label="How students join">
                  <select name="joinMode" defaultValue={batch.joinMode} className={fieldClass}>
                    <option value="approval">Request to join (you approve, then they pay)</option>
                    <option value="open">Open (they pay and join instantly)</option>
                  </select>
                </FormField>
                <FormField label="Seats"><input type="number" min={1} name="capacity" defaultValue={batch.capacity ?? ""} placeholder="No limit" className={fieldClass} /></FormField>
              </ActionForm>
            </DashboardCard>
          )}

          <DashboardCard title={batch.isActive ? "Close this batch" : "This batch is closed"}>
            <ActionForm
              action={setBatchOpenAction}
              submit={batch.isActive ? "Close batch" : "Reopen batch"}
              tone={batch.isActive ? "danger" : "primary"}
              confirm={batch.isActive ? `Close ${batch.name}? It takes no new students, payments or classes until you reopen it.${upcoming ? ` It still has ${upcoming} upcoming ${upcoming === 1 ? "class" : "classes"}: cancel them on the Classes page.` : ""}` : undefined}
            >
              <input type="hidden" name="batchId" value={batchId} />
              <input type="hidden" name="open" value={batch.isActive ? "0" : "1"} />
              <p className="text-sm text-ink-500">
                {batch.isActive ? "For when a course ends. Students keep their recordings, files and marks." : "Students can still see their recordings, files and marks."}
              </p>
            </ActionForm>
          </DashboardCard>
        </div>

      </div>
    </div>
  );
}
