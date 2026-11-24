import { pgTable, uuid, text, integer, index } from "drizzle-orm/pg-core";
import { batches } from "../core/batches";
import { profiles } from "../core/profiles";
import { timestamps } from "../common";
import { materialFolders } from "./materialFolders";

/** Files teachers share with a batch (stored in the private Supabase Storage bucket "study-materials"). */
export const studyMaterials = pgTable(
  "study_materials",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    /** Null means shared with every batch. */
    batchId: uuid("batch_id").references(() => batches.id, { onDelete: "cascade" }),
    /** Null for files shared outside any folder. A file in a folder has the folder's batch. */
    folderId: uuid("folder_id").references(() => materialFolders.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    storagePath: text("storage_path").notNull(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type"),
    sizeBytes: integer("size_bytes"),
    uploadedBy: uuid("uploaded_by").references(() => profiles.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [index("study_materials_batch_idx").on(t.batchId), index("study_materials_folder_idx").on(t.folderId)]
);
