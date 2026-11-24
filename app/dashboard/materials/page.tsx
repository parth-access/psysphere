import { desc, eq, inArray, isNull, or, and } from "drizzle-orm";
import { FolderOpen } from "lucide-react";
import { db } from "@/db";
import { studyMaterials } from "@/db/schema/academic/studyMaterials";
import { batches } from "@/db/schema/core/batches";
import { PageHeader } from "@/features/dashboard/ui/PageHeader";
import { DashboardCard } from "@/features/dashboard/ui/DashboardCard";
import { enforcePageRole } from "@/server/authorization/requireRole";
import { ROLES } from "@/server/authorization/roles";
import { visibleBatchIds } from "@/server/authorization/access";
import { MaterialForm } from "@/features/materials/ui/MaterialForm";
import { FolderGrid } from "@/features/materials/ui/FolderGrid";
import { FileList } from "@/features/materials/ui/FileList";
import { NewFolderButton } from "@/features/materials/ui/FolderControls";
import { folderCards } from "@/src/domains/materials/folders";

export const dynamic = "force-dynamic";

export default async function MaterialsPage({ searchParams }: { searchParams: Promise<{ uploaded?: string; error?: string }> }) {
  const me = await enforcePageRole([ROLES.ADMIN, ROLES.TEACHER, ROLES.STUDENT]);
  const sp = await searchParams;
  const ids = await visibleBatchIds(me);
  const canUpload = me.role !== "student";

  const visible = ids === "all" ? undefined : ids.length ? or(isNull(studyMaterials.batchId), inArray(studyMaterials.batchId, ids)) : isNull(studyMaterials.batchId);
  const [folders, files, myBatches] = await Promise.all([
    folderCards({ batchIds: ids }),
    db
      .select({ m: studyMaterials, batchName: batches.name })
      .from(studyMaterials)
      .leftJoin(batches, eq(batches.id, studyMaterials.batchId))
      .where(and(isNull(studyMaterials.folderId), visible))
      .orderBy(desc(studyMaterials.createdAt))
      .limit(200),
    !canUpload
      ? []
      : db
          .select({ id: batches.id, name: batches.name })
          .from(batches)
          .where(ids === "all" ? eq(batches.isActive, true) : ids.length ? and(eq(batches.isActive, true), inArray(batches.id, ids)) : eq(batches.id, "00000000-0000-0000-0000-000000000000")),
  ]);
  const nothing = folders.length === 0 && files.length === 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Study material"
        description={canUpload ? "Folders and files for your batches. Each folder is seen only by its batch." : "Notes, worksheets and slides from your teacher."}
        action={canUpload ? <NewFolderButton batches={myBatches} /> : undefined}
      />
      {sp.uploaded && <p role="status" className="rounded-xl bg-sage-100 px-4 py-3 text-sm font-medium text-sage-600">File shared with students.</p>}
      {sp.error && <p role="alert" className="rounded-xl bg-rose-100 px-4 py-3 text-sm font-medium text-rose-600">{sp.error}</p>}

      <div className={`grid gap-8 ${canUpload ? "lg:grid-cols-3" : ""}`}>
        <div className={`space-y-6 ${canUpload ? "lg:col-span-2" : ""}`}>
          {nothing ? (
            <DashboardCard>
              <div className="flex flex-col items-center gap-3 py-8 text-center">
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gold-100 text-gold-700"><FolderOpen className="h-6 w-6" aria-hidden="true" /></span>
                <p className="font-semibold text-ink-900">Nothing shared yet</p>
                <p className="max-w-sm text-sm text-ink-500">
                  {canUpload ? "Make a folder for a batch, such as one per chapter, then add files and subfolders inside it." : "Your teacher’s notes and worksheets will appear here."}
                </p>
              </div>
            </DashboardCard>
          ) : (
            <>
              {folders.length > 0 && (
                <section aria-labelledby="folders-heading" className="space-y-3">
                  <h2 id="folders-heading" className="font-serif text-xl text-ink-900">Folders</h2>
                  <FolderGrid folders={folders} showBatch={canUpload && myBatches.length > 1} />
                </section>
              )}
              {files.length > 0 && (
                <DashboardCard title={folders.length ? "Other files" : "Files"}>
                  <FileList canDelete={canUpload} files={files.map(({ m, batchName }) => ({ ...m, place: batchName ?? "All batches" }))} />
                </DashboardCard>
              )}
            </>
          )}
        </div>

        {canUpload && (
          <DashboardCard title="Share a single file">
            <p className="-mt-1 mb-4 text-sm text-ink-500">For a file that doesn’t belong in a folder. To add to a folder, open it first.</p>
            <MaterialForm batches={myBatches} canShareWithAll={me.role === "admin"} />
          </DashboardCard>
        )}
      </div>
    </div>
  );
}
