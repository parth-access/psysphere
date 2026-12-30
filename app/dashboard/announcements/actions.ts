"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { requireRole } from "@/server/authorization/requireRole";
import { fields, formResult, type FormState } from "@/server/formResult";
import { createAnnouncement, deleteAnnouncement, emailAnnouncement } from "@/src/domains/announcements/service";
import { studentsIn } from "@/src/domains/users/audience";

const schema = z.object({
  title: z.string().min(3, "Enter a title").max(120, "Keep the title under 120 letters"),
  body: z.string().min(1, "Write the message").max(3000, "Keep the message under 3,000 letters"),
  batchId: z.guid().or(z.literal("")).transform((v) => v || null),
});

export async function createAnnouncementAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    const admin = await requireRole(["admin"]);
    const a = await createAnnouncement({ ...schema.parse(fields(fd)), createdBy: admin.id });
    revalidatePath("/dashboard", "layout");
    if (fd.get("email") !== "on") return "Posted.";
    const students = await studentsIn(a.batchId);
    // Emails go one at a time, so they carry on after the page has answered.
    after(() => emailAnnouncement(a, students));
    return `Posted. Emailing ${students.length} student${students.length === 1 ? "" : "s"} now.`;
  });
}

export async function deleteAnnouncementAction(fd: FormData) {
  await requireRole(["admin"]);
  await deleteAnnouncement(z.guid().parse(fd.get("id")));
  revalidatePath("/dashboard", "layout");
}
