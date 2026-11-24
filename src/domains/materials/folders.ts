import { and, count, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { materialFolders } from "@/db/schema/academic/materialFolders";
import { studyMaterials } from "@/db/schema/academic/studyMaterials";
import { batches } from "@/db/schema/core/batches";

export type Folder = typeof materialFolders.$inferSelect;
export type FolderCard = { id: string; name: string; batchName: string; folders: number; files: number };

export async function getFolder(id: string) {
  const [folder] = await db.select().from(materialFolders).where(eq(materialFolders.id, id));
  return folder ?? null;
}

/** The folder and everything above it, top folder first, for breadcrumbs and the depth limit. */
export async function folderTrail(id: string) {
  const rows = await db.execute<{ id: string; name: string; depth: number }>(sql`
    with recursive up as (
      select id, name, parent_id, 0 as depth from material_folders where id = ${id}
      union all
      select f.id, f.name, f.parent_id, up.depth + 1 from material_folders f join up on f.id = up.parent_id
    )
    select id, name, depth from up order by depth desc`);
  return [...rows].map((r) => ({ id: r.id, name: r.name }));
}

/** The folder's own ID and every subfolder below it. */
export async function folderTreeIds(id: string) {
  const rows = await db.execute<{ id: string }>(sql`
    with recursive down as (
      select id from material_folders where id = ${id}
      union all
      select f.id from material_folders f join down on f.parent_id = down.id
    )
    select id from down`);
  return [...rows].map((r) => r.id);
}

/** Everything below a folder, at any depth, so deleting it can say exactly what goes with it. */
export async function folderTreeTotals(id: string) {
  const ids = await folderTreeIds(id);
  const [files] = await db.select({ n: count() }).from(studyMaterials).where(inArray(studyMaterials.folderId, ids));
  return { folders: ids.length - 1, files: files?.n ?? 0 };
}

export async function siblingNames(batchId: string, parentId: string | null, exceptId?: string) {
  const rows = await db
    .select({ id: materialFolders.id, name: materialFolders.name })
    .from(materialFolders)
    .where(and(eq(materialFolders.batchId, batchId), parentId ? eq(materialFolders.parentId, parentId) : isNull(materialFolders.parentId)));
  return rows.filter((r) => r.id !== exceptId).map((r) => r.name);
}

/** Folders with how many subfolders and files each holds directly, sorted by name. */
export async function folderCards(where: { parentId: string } | { batchIds: string[] | "all" }): Promise<FolderCard[]> {
  const filter =
    "parentId" in where
      ? eq(materialFolders.parentId, where.parentId)
      : where.batchIds === "all"
        ? isNull(materialFolders.parentId)
        : where.batchIds.length
          ? and(isNull(materialFolders.parentId), inArray(materialFolders.batchId, where.batchIds))
          : sql`false`;
  const folders = await db
    .select({ id: materialFolders.id, name: materialFolders.name, batchName: batches.name })
    .from(materialFolders)
    .innerJoin(batches, eq(batches.id, materialFolders.batchId))
    .where(filter)
    .orderBy(sql`lower(${materialFolders.name})`);
  if (folders.length === 0) return [];

  const ids = folders.map((f) => f.id);
  const [subfolders, files] = await Promise.all([
    db.select({ id: materialFolders.parentId, n: count() }).from(materialFolders).where(inArray(materialFolders.parentId, ids)).groupBy(materialFolders.parentId),
    db.select({ id: studyMaterials.folderId, n: count() }).from(studyMaterials).where(inArray(studyMaterials.folderId, ids)).groupBy(studyMaterials.folderId),
  ]);
  const subCount = new Map(subfolders.map((r) => [r.id, r.n]));
  const fileCount = new Map(files.map((r) => [r.id, r.n]));
  return folders.map((f) => ({ ...f, folders: subCount.get(f.id) ?? 0, files: fileCount.get(f.id) ?? 0 }));
}
