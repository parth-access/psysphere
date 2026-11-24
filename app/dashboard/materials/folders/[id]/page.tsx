import Link from "next/link";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { ChevronRight, FolderOpen, Users } from "lucide-react";
import { db } from "@/db";
import { studyMaterials } from "@/db/schema/academic/studyMaterials";
import { batches } from "@/db/schema/core/batches";
import { PageHeader } from "@/features/dashboard/ui/PageHeader";
import { DashboardCard } from "@/features/dashboard/ui/DashboardCard";
import { enforcePageRole } from "@/server/authorization/requireRole";
import { ROLES } from "@/server/authorization/roles";
import { canAccessBatch, canManageBatch } from "@/server/authorization/access";
import { MaterialForm } from "@/features/materials/ui/MaterialForm";
import { FolderGrid } from "@/features/materials/ui/FolderGrid";
import { FileList } from "@/features/materials/ui/FileList";
import { FolderMenu, NewFolderButton } from "@/features/materials/ui/FolderControls";
import { folderCards, folderTrail, folderTreeTotals, getFolder } from "@/src/domains/materials/folders";
import { MAX_FOLDER_DEPTH } from "@/src/domains/materials/folderRules";
import { isUuid } from "@/lib/ids";

export const dynamic = "force-dynamic";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export default async function FolderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ uploaded?: string }> }) {
  const me = await enforcePageRole([ROLES.ADMIN, ROLES.TEACHER, ROLES.STUDENT]);
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const folder = isUuid(id) ? await getFolder(id) : null;
  // Someone outside the batch gets the same answer as for a folder that doesn't exist.
  if (!folder || !(await canAccessBatch(me, folder.batchId))) notFound();

  const [trail, subfolders, files, [batch], canManage, totals] = await Promise.all([
    folderTrail(folder.id),
    folderCards({ parentId: folder.id }),
    db.select().from(studyMaterials).where(eq(studyMaterials.folderId, folder.id)).orderBy(desc(studyMaterials.createdAt)),
    db.select({ name: batches.name }).from(batches).where(eq(batches.id, folder.batchId)),
    canManageBatch(me, folder.batchId),
    folderTreeTotals(folder.id),
  ]);
  const deepest = trail.length >= MAX_FOLDER_DEPTH;
  const empty = subfolders.length === 0 && files.length === 0;
  const contents = totals.folders + totals.files === 0 ? "Empty" : [totals.folders && plural(totals.folders, "folder"), totals.files && plural(totals.files, "file")].filter(Boolean).join(" and ");

  return (
    <div className="space-y-6">
      <nav aria-label="Folder path">
        <ol className="flex flex-wrap items-center gap-1 text-sm text-ink-500">
          <li><Link href="/dashboard/materials" className="rounded px-1 font-medium hover:text-ink-900 hover:underline">Study material</Link></li>
          {trail.map((f, i) => (
            <li key={f.id} className="flex min-w-0 items-center gap-1">
              <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {i === trail.length - 1 ? (
                <span aria-current="page" className="max-w-[16rem] truncate px-1 font-semibold text-ink-900">{f.name}</span>
              ) : (
                <Link href={`/dashboard/materials/folders/${f.id}`} className="max-w-[16rem] truncate rounded px-1 font-medium hover:text-ink-900 hover:underline">{f.name}</Link>
              )}
            </li>
          ))}
        </ol>
      </nav>

      <PageHeader
        title={folder.name}
        action={canManage ? <FolderMenu folder={{ id: folder.id, name: folder.name }} contents={contents} /> : undefined}
      />
      <p className="-mt-6 inline-flex items-center gap-2 rounded-full bg-forest-50 px-3 py-1 text-[13px] font-medium text-forest-800">
        <Users className="h-3.5 w-3.5" aria-hidden="true" /> {batch?.name} {canManage && "· only this batch can see it"}
      </p>
      {sp.uploaded && <p role="status" className="rounded-xl bg-sage-100 px-4 py-3 text-sm font-medium text-sage-600">File added to this folder.</p>}

      <div className={`grid gap-8 ${canManage ? "lg:grid-cols-3" : ""}`}>
        <div className={`space-y-6 ${canManage ? "lg:col-span-2" : ""}`}>
          <section aria-labelledby="subfolders-heading" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="subfolders-heading" className="font-serif text-xl text-ink-900">Folders</h2>
              {canManage && !deepest && <NewFolderButton parentId={folder.id} label="New subfolder" />}
            </div>
            {subfolders.length ? (
              <FolderGrid folders={subfolders} />
            ) : (
              <p className="text-sm text-ink-500">{canManage ? (deepest ? `No subfolders. Folders can only go ${MAX_FOLDER_DEPTH} levels deep.` : "No subfolders yet.") : "No subfolders."}</p>
            )}
          </section>

          <DashboardCard title="Files">
            {files.length ? (
              <FileList canDelete={canManage} files={files.map((m) => ({ ...m, place: "" }))} />
            ) : (
              <div className="flex flex-col items-center gap-2 py-6 text-center">
                <FolderOpen className="h-6 w-6 text-ink-300" aria-hidden="true" />
                <p className="text-sm text-ink-500">{canManage ? "No files here yet. Share one with “Add a file here”." : "No files here yet."}</p>
              </div>
            )}
          </DashboardCard>
        </div>

        {canManage && (
          <DashboardCard title="Add a file here">
            <MaterialForm batches={[]} canShareWithAll={false} folder={{ id: folder.id, batchId: folder.batchId }} />
          </DashboardCard>
        )}
      </div>
    </div>
  );
}
