import { and, eq, inArray, isNull, sql } from "drizzle-orm";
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

/** Everything below a folder, at any depth, so deleting it can say exactly what goes with it. One round trip. */
export async function folderTreeTotals(id: string) {
  const [row] = await db.execute<{ folders: number; files: number }>(sql`
    with recursive down as (
      select id from material_folders where id = ${id}
      union all
      select f.id from material_folders f join down on f.parent_id = down.id
    )
    select (select count(*)::int - 1 from down) as folders,
           (select count(*)::int from study_materials where folder_id in (select id from down)) as files`);
  return { folders: Number(row?.folders ?? 0), files: Number(row?.files ?? 0) };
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
  // The counts come from subqueries in the same statement, so the cards cost one round trip.
  return db
    .select({
      id: materialFolders.id,
      name: materialFolders.name,
      batchName: batches.name,
      folders: sql<number>`(select count(*)::int from material_folders sub where sub.parent_id = ${materialFolders.id})`.mapWith(Number),
      files: sql<number>`(select count(*)::int from ${studyMaterials} where ${studyMaterials.folderId} = ${materialFolders.id})`.mapWith(Number),
    })
    .from(materialFolders)
    .innerJoin(batches, eq(batches.id, materialFolders.batchId))
    .where(filter)
    .orderBy(sql`lower(${materialFolders.name})`);
}
