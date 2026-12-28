export const dynamic = "force-dynamic";
import { PageHeader } from "@/features/dashboard/ui/PageHeader";
import { DashboardCard } from "@/features/dashboard/ui/DashboardCard";
import { DataTable } from "@/features/dashboard/ui/DataTable";
import { EmptyState } from "@/features/dashboard/ui/EmptyState";
import { Inbox } from "lucide-react";
import { StatusBadge } from "@/features/dashboard/ui/StatusBadge";
import { studentRepository } from "@/src/domains/users/repository";
import { PAGE_SIZE, Pager, pageFrom } from "@/features/dashboard/ui/Pager";
import Link from "next/link";
import { redirect } from "next/navigation";
import { enforcePageRole } from "@/server/authorization/requireRole";
import { ROLES } from "@/server/authorization/roles";

export default async function StudentsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await enforcePageRole([ROLES.ADMIN]);
  const page = pageFrom((await searchParams).page);
  const { rows: studentsData, total } = await studentRepository.findStudents(page, PAGE_SIZE);
  if (page > 1 && studentsData.length === 0) redirect("/dashboard/students");

  const columns = [
    { header: "Student Name", accessorKey: "fullName" as const, className: "font-medium text-ink-900" },
    { header: "Email", accessorKey: "email" as const, className: "text-ink-500" },
    { header: "Admission No.", accessorKey: "admissionNumber" as const, className: "text-ink-500 font-mono text-xs" },
    { header: "Enrollment Date", accessorKey: "enrollmentDate" as const, className: "text-ink-500 hidden sm:table-cell" },
    {
      header: "Actions",
      cell: (item: any) => (
        <div className="flex items-center gap-3 text-sm">
          <Link href={`/dashboard/students/${item.id}`} className="text-brand-primary hover:text-brand-primary-hover font-medium">View Profile</Link>
        </div>
      )
    }
  ];

  return (
    <div className="space-y-6">
      <PageHeader 
        title="Students" 
        description="Manage enrolled students and their academic profiles." 
      />

      <DashboardCard>
        <DataTable emptyState={<EmptyState icon={<Inbox />} title="No enrolled students" description="Students will appear here once their admission is confirmed and they complete onboarding." />} data={studentsData} columns={columns} />
      </DashboardCard>
      <Pager path="/dashboard/students" page={page} total={total} />
    </div>
  );
}
