import { and, desc, eq, gte, inArray, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { announcements } from "@/db/schema/core/announcements";
import { batches } from "@/db/schema/core/batches";
import { sendOneByOne } from "../email/bulk";
import { emailService } from "../email/service";
import { appUrl } from "../joining/tokens";
import { studentsIn } from "../users/audience";

/** Students see an announcement for this many days. */
export const SHOWN_DAYS = 30;

const rows = () =>
  db
    .select({ a: announcements, batchName: batches.name })
    .from(announcements)
    .leftJoin(batches, eq(batches.id, announcements.batchId))
    .orderBy(desc(announcements.createdAt));

export const listAnnouncements = () => rows().limit(50);

/** What a student in these batches should see: notices for them and for everyone, newest first. */
export const announcementsFor = (batchIds: string[]) =>
  batchIds.length
    ? rows()
        .where(
          and(
            gte(announcements.createdAt, new Date(Date.now() - SHOWN_DAYS * 86_400_000)),
            or(isNull(announcements.batchId), inArray(announcements.batchId, batchIds))
          )
        )
        .limit(5)
    : Promise.resolve([]);

export async function createAnnouncement(values: { title: string; body: string; batchId: string | null; createdBy: string }) {
  const [a] = await db.insert(announcements).values(values).returning();
  return a;
}

export const deleteAnnouncement = (id: string) => db.delete(announcements).where(eq(announcements.id, id));

export function emailAnnouncement(a: typeof announcements.$inferSelect, students: Awaited<ReturnType<typeof studentsIn>>) {
  return sendOneByOne(students, (s) =>
    emailService.sendNotice(
      s.email,
      a.title,
      { eyebrow: "Announcement", heading: a.title, name: s.name, lines: [a.body], button: { href: appUrl("/dashboard/student"), label: "Open my dashboard" } },
      "announcement",
      "announcement",
      a.id
    )
  );
}
