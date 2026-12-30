import { ilike, or, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

/** Matches rows where any of the columns contains the text. Nothing typed matches everything. */
export function contains(text: string, ...columns: PgColumn[]): SQL | undefined {
  if (!text) return undefined;
  const pattern = `%${text.replace(/[\\%_]/g, "\\$&")}%`;
  return or(...columns.map((c) => ilike(c, pattern)));
}

/** The search text from the address (?q=…). */
export const searchFrom = (value: string | string[] | undefined) => (typeof value === "string" ? value.trim().slice(0, 100) : "");
