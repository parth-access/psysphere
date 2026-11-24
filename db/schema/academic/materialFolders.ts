import { pgTable, uuid, text, index, type AnyPgColumn } from "drizzle-orm/pg-core";
import { batches } from "../core/batches";
import { profiles } from "../core/profiles";
import { timestamps } from "../common";

/**
 * Study Material folders. A top folder belongs to one batch, and its subfolders copy that batch,
 * so only that batch (and its teacher and admins) can see anything inside.
 */
export const materialFolders = pgTable(
  "material_folders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    batchId: uuid("batch_id").notNull().references(() => batches.id, { onDelete: "cascade" }),
    /** Null for a top folder. Deleting a folder deletes its subfolders. */
    parentId: uuid("parent_id").references((): AnyPgColumn => materialFolders.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdBy: uuid("created_by").references(() => profiles.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [index("material_folders_batch_idx").on(t.batchId), index("material_folders_parent_idx").on(t.parentId)]
);
