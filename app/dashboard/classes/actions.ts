"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { requireRole } from "@/server/authorization/requireRole";
import { fields, formResult, type FormState } from "@/server/formResult";
import { cancelClass, scheduleClasses, tellStudents, updateClass, type ClassDetails } from "@/src/domains/classes/service";

const classSchema = z
  .object({
    title: z.string().min(1, "Enter the class title").max(100, "Keep the title under 100 letters"),
    topicTitle: z.string().min(1, "Enter the topic").max(200, "Keep the topic under 200 letters"),
    date: z.iso.date("Choose a date"),
    time: z.string().regex(/^\d{2}:\d{2}$/, "Choose a time"),
    duration: z.coerce.number("Choose the length").int().min(5, "Choose the length").max(600, "That class is too long"),
  })
  // The form's date and time are Indian time.
  .transform(({ title, topicTitle, date, time, duration }): ClassDetails => {
    const startsAt = new Date(`${date}T${time}:00+05:30`);
    return { title, topicTitle, startsAt, endsAt: new Date(startsAt.getTime() + duration * 60_000) };
  });

const refresh = () => revalidatePath("/dashboard", "layout");

export async function createClassSessionAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    const me = await requireRole(["admin", "teacher"]);
    const batchId = z.guid("Choose a batch").parse(fd.get("batchId"));
    const weeks = z.coerce.number().int().min(1).max(24).parse(fd.get("weeks"));
    try {
      const { added, skipped } = await scheduleClasses(me, batchId, classSchema.parse(fields(fd)), weeks);
      const clash = skipped.length ? `The batch already had a class on ${skipped.join("; ")}.` : "";
      return `${added === 0 ? "Nothing added." : added === 1 ? "Class scheduled." : `${added} classes scheduled.`} ${clash}`.trim();
    } finally {
      refresh();
    }
  });
}

export async function updateClassAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    const me = await requireRole(["admin", "teacher"]);
    const details = classSchema.parse(fields(fd));
    const { batchId, batchName, movedFrom } = await updateClass(me, z.guid().parse(fd.get("sessionId")), details);
    // Emails go one at a time, so they carry on after the page has answered.
    if (movedFrom) after(() => tellStudents(batchId, { batchName, title: details.title, from: movedFrom, to: details.startsAt }));
    refresh();
    return movedFrom ? "Saved. Students are being emailed the new time." : "Saved.";
  });
}

export async function cancelClassAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    const me = await requireRole(["admin", "teacher"]);
    const c = await cancelClass(me, z.guid().parse(fd.get("sessionId")));
    if (c.tellStudents) after(() => tellStudents(c.batchId, { batchName: c.batchName, title: c.title, from: c.startsAt, to: null }));
    // A refresh would take this form, and its message, off the page.
    if (!c.calendarCleared) return "Cancelled, but it's still in Google Calendar. Delete it there.";
    refresh();
    return "Cancelled.";
  });
}
