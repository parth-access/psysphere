import { pgTable, uuid, text, index } from "drizzle-orm/pg-core";
import { timestamps } from "../common";
import { batches } from "./batches";
import { profiles } from "./profiles";

/** A notice for the students of one batch, or of every batch when batchId is null. */
export const announcements = pgTable(
  "announcements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    batchId: uuid("batch_id").references(() => batches.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    body: text("body").notNull(),
    createdBy: uuid("created_by").references(() => profiles.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [index("announcements_batch_created_idx").on(t.batchId, t.createdAt)]
).enableRLS();
