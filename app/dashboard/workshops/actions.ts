"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { requireRole } from "@/server/authorization/requireRole";
import { fields, formResult, type FormState } from "@/server/formResult";
import {
  cancelWorkshop,
  createWorkshop,
  sendJoinInvites,
  sendWorkshopReminders,
  setAttendance,
  setWorkshopPublished,
  tellRegistered,
  updateWorkshop,
  WorkshopError,
} from "@/src/domains/workshops/service";

const idSchema = z.guid();

const workshopSchema = z
  .object({
    title: z.string().min(3, "Title is too short").max(120, "Keep the title under 120 letters"),
    description: z.string().max(2000, "Keep the description under 2,000 letters").transform((v) => v || null),
    classLevel: z.enum(["class_11", "class_12", "both"]).transform((v) => (v === "both" ? null : v)),
    date: z.iso.date("Pick a date"),
    time: z.string().regex(/^\d{2}:\d{2}$/, "Pick a time"),
    durationMin: z.coerce.number("Enter the length in minutes").int().min(15, "At least 15 minutes").max(240, "At most 240 minutes"),
    capacity: z.string().transform((v) => (v ? Number(v) : null)).pipe(z.number("Enter the seats as a number").int("Enter whole seats").positive("There must be at least one seat").nullable()),
  })
  .transform(({ date, time, durationMin, ...rest }) => {
    const startsAt = new Date(`${date}T${time}:00+05:30`);
    return { ...rest, startsAt, endsAt: new Date(startsAt.getTime() + durationMin * 60_000) };
  });

function refresh() {
  revalidatePath("/dashboard", "layout");
  revalidatePath("/workshops", "layout");
  revalidatePath("/");
}

export async function createWorkshopAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    const admin = await requireRole(["admin"]);
    const v = workshopSchema.parse(fields(fd));
    if (v.startsAt < new Date()) throw new WorkshopError("The workshop must be in the future.");
    let id: string;
    try {
      ({ id } = await createWorkshop({ ...v, createdBy: admin.id }));
    } catch (err) {
      if (err instanceof WorkshopError) throw err;
      console.error("[create workshop]", err);
      throw new WorkshopError("Couldn't create the workshop. Check the Google Calendar connection.");
    }
    refresh();
    redirect(`/dashboard/workshops/${id}`);
  });
}

export async function updateWorkshopAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    await requireRole(["admin"]);
    const id = idSchema.parse(fd.get("id"));
    const { movedFrom } = await updateWorkshop(id, workshopSchema.parse(fields(fd)));
    // Emails go one at a time, so they carry on after the page has answered.
    if (movedFrom) after(() => tellRegistered(id, movedFrom));
    refresh();
    return movedFrom ? "Saved. Everyone registered is being emailed the new time." : "Saved.";
  });
}

export async function cancelWorkshopAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    await requireRole(["admin"]);
    const id = idSchema.parse(fd.get("id"));
    const cleared = await cancelWorkshop(id);
    after(() => tellRegistered(id, null));
    if (!cleared) return "Cancelled, but it's still in Google Calendar. Delete it there.";
    refresh();
    return "Cancelled.";
  });
}

export async function togglePublishedAction(formData: FormData) {
  await requireRole(["admin"]);
  const id = idSchema.parse(formData.get("id"));
  await setWorkshopPublished(id, formData.get("publish") === "1");
  revalidatePath(`/dashboard/workshops/${id}`);
  revalidatePath("/workshops");
}

export async function toggleAttendanceAction(formData: FormData) {
  await requireRole(["admin"]);
  const workshopId = idSchema.parse(formData.get("workshopId"));
  const registrationId = idSchema.parse(formData.get("registrationId"));
  await setAttendance(registrationId, formData.get("attended") === "1");
  revalidatePath(`/dashboard/workshops/${workshopId}`);
}

export async function sendRemindersAction(formData: FormData) {
  await requireRole(["admin"]);
  const id = idSchema.parse(formData.get("id"));
  const r = await sendWorkshopReminders(id);
  revalidatePath(`/dashboard/workshops/${id}`);
  redirect(`/dashboard/workshops/${id}?notice=${encodeURIComponent(`Reminder sent to ${r.sent} of ${r.total} students`)}`);
}

export async function sendJoinInvitesAction(formData: FormData) {
  await requireRole(["admin"]);
  const id = idSchema.parse(formData.get("id"));
  const r = await sendJoinInvites(id, formData.get("onlyAttended") === "on");
  revalidatePath(`/dashboard/workshops/${id}`);
  redirect(`/dashboard/workshops/${id}?notice=${encodeURIComponent(`Join invitation sent to ${r.sent} of ${r.total} students`)}`);
}
