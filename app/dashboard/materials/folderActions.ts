"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { materialFolders } from "@/db/schema/academic/materialFolders";
import { studyMaterials } from "@/db/schema/academic/studyMaterials";
import { requireRole } from "@/server/authorization/requireRole";
import { canManageBatch } from "@/server/authorization/access";
import { folderTrail, folderTreeIds, getFolder, siblingNames } from "@/src/domains/materials/folders";
import { MAX_FOLDER_DEPTH, MAX_FOLDER_NAME, folderNameProblem } from "@/src/domains/materials/folderRules";
import { deleteMaterialFiles } from "@/src/domains/materials/storage";

export type FolderFormState = { error?: string; name?: string; done?: number };

const nameOf = (formData: FormData) => String(formData.get("name") ?? "").trim().replace(/\s+/g, " ");
const id = z.string().uuid();

function checkName(name: string, siblings: string[]) {
  if (!name) return "Give the folder a name.";
  if (name.length > MAX_FOLDER_NAME) return `Keep the name under ${MAX_FOLDER_NAME} characters.`;
  return folderNameProblem(name, siblings);
}

/** A top folder needs a batch. A subfolder takes its parent's batch, so it can't be shared more widely than the folder it sits in. */
export async function createFolderAction(_prev: FolderFormState, formData: FormData): Promise<FolderFormState> {
  const me = await requireRole(["admin", "teacher"]);
  const name = nameOf(formData);
  const parentId = id.safeParse(formData.get("parentId"));
  let batchId: string;
  let parent: string | null = null;

  if (parentId.success) {
    const folder = await getFolder(parentId.data);
    if (!folder || !(await canManageBatch(me, folder.batchId))) return { error: "That folder isn't one you can add to.", name };
    if ((await folderTrail(folder.id)).length >= MAX_FOLDER_DEPTH) return { error: `Folders can only go ${MAX_FOLDER_DEPTH} levels deep.`, name };
    batchId = folder.batchId;
    parent = folder.id;
  } else {
    const batch = id.safeParse(formData.get("batchId"));
    if (!batch.success) return { error: "Choose which batch can see this folder.", name };
    if (!(await canManageBatch(me, batch.data))) return { error: "You can only make folders for your own batches.", name };
    batchId = batch.data;
  }

  const problem = checkName(name, await siblingNames(batchId, parent));
  if (problem) return { error: problem, name };

  await db.insert(materialFolders).values({ batchId, parentId: parent, name, createdBy: me.id });
  revalidatePath("/dashboard/materials", "layout");
  return { done: Date.now() };
}

export async function renameFolderAction(_prev: FolderFormState, formData: FormData): Promise<FolderFormState> {
  const me = await requireRole(["admin", "teacher"]);
  const name = nameOf(formData);
  const folderId = id.safeParse(formData.get("folderId"));
  const folder = folderId.success ? await getFolder(folderId.data) : null;
  if (!folder || !(await canManageBatch(me, folder.batchId))) return { error: "That folder isn't one you can change.", name };

  const problem = checkName(name, await siblingNames(folder.batchId, folder.parentId, folder.id));
  if (problem) return { error: problem, name };

  await db.update(materialFolders).set({ name, updatedAt: new Date() }).where(eq(materialFolders.id, folder.id));
  revalidatePath("/dashboard/materials", "layout");
  return { done: Date.now() };
}

/** Removes the stored files first: the database deletes the subfolders and file rows by itself, but storage doesn't know about them. */
export async function deleteFolderAction(formData: FormData) {
  const me = await requireRole(["admin", "teacher"]);
  const folderId = id.parse(formData.get("folderId"));
  const folder = await getFolder(folderId);
  if (!folder) redirect("/dashboard/materials");
  if (!(await canManageBatch(me, folder.batchId))) throw new Error("Not allowed");

  const ids = await folderTreeIds(folder.id);
  const files = await db.select({ path: studyMaterials.storagePath }).from(studyMaterials).where(inArray(studyMaterials.folderId, ids));
  await deleteMaterialFiles(files.map((f) => f.path));
  await db.delete(materialFolders).where(eq(materialFolders.id, folder.id));

  revalidatePath("/dashboard/materials", "layout");
  redirect(folder.parentId ? `/dashboard/materials/folders/${folder.parentId}` : "/dashboard/materials");
}
