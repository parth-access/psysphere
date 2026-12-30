import { db } from "@/db";
import { workshops, workshopRegistrations } from "@/db/schema/core/workshops";
import { and, asc, count, eq, gt, desc, isNull, type SQL } from "drizzle-orm";
import { sendOneByOne } from "../email/bulk";
import { emailService } from "../email/service";
import { appUrl } from "../joining/tokens";
import type { ClassLevel } from "../joining/plans";
import { UserError } from "@/server/errors";
import {
  createCalendarEvent,
  deleteCalendarEvent,
  findCalendarEventBySessionId,
  generateDeterministicUuid,
  getConnectedClient,
  updateCalendarEvent,
} from "@/server/integrations/google";

export class WorkshopError extends UserError {}

const IST = "Asia/Kolkata";

/** "Sat, 24 Oct · 5:00 – 6:00 PM IST" */
export function formatWorkshopTime(startsAt: Date, endsAt: Date) {
  const day = startsAt.toLocaleDateString("en-IN", { timeZone: IST, weekday: "short", day: "numeric", month: "short" });
  const t = (d: Date) => d.toLocaleTimeString("en-IN", { timeZone: IST, hour: "numeric", minute: "2-digit", hour12: true });
  return `${day} · ${t(startsAt)} – ${t(endsAt)} IST`;
}

/* ------------------------------------------------------------------ */
/* Public                                                              */
/* ------------------------------------------------------------------ */

/** Published workshops matching a condition, soonest first, each with its free seats (null when there's no limit). */
async function publishedWorkshops(which: SQL) {
  const rows = await db
    .select({ workshop: workshops, registered: count(workshopRegistrations.id) })
    .from(workshops)
    .leftJoin(workshopRegistrations, eq(workshopRegistrations.workshopId, workshops.id))
    .where(and(eq(workshops.isPublished, true), isNull(workshops.cancelledAt), which))
    .groupBy(workshops.id)
    .orderBy(asc(workshops.startsAt));
  return rows.map(({ workshop: w, registered }) => ({
    ...w,
    seatsLeft: w.capacity == null ? null : Math.max(0, w.capacity - registered),
  }));
}

export const listUpcomingWorkshops = () => publishedWorkshops(gt(workshops.endsAt, new Date()));

export async function getPublicWorkshop(id: string) {
  return (await publishedWorkshops(eq(workshops.id, id)))[0] ?? null;
}

export interface RegisterInput {
  workshopId: string;
  studentName: string;
  email: string;
  phone: string;
  parentName: string;
  parentPhone: string;
  classLevel: ClassLevel;
}

export async function registerForWorkshop(input: RegisterInput) {
  const w = await getPublicWorkshop(input.workshopId);
  if (!w) throw new WorkshopError("This workshop isn't available.");
  if (w.endsAt < new Date()) throw new WorkshopError("This workshop has already happened.");

  const email = input.email.trim().toLowerCase();
  const [existing] = await db
    .select({ id: workshopRegistrations.id })
    .from(workshopRegistrations)
    .where(and(eq(workshopRegistrations.workshopId, w.id), eq(workshopRegistrations.email, email)))
    .limit(1);

  if (!existing && w.seatsLeft !== null && w.seatsLeft <= 0) {
    throw new WorkshopError("Sorry, this workshop is full.");
  }

  let registrationId = existing?.id;
  if (!existing) {
    const [row] = await db
      .insert(workshopRegistrations)
      .values({
        workshopId: w.id,
        studentName: input.studentName.trim(),
        email,
        phone: input.phone.trim(),
        parentName: input.parentName.trim(),
        parentPhone: input.parentPhone.trim(),
        classLevel: input.classLevel,
      })
      .onConflictDoNothing()
      .returning({ id: workshopRegistrations.id });
    registrationId = row?.id;
  }

  // (Re)send the confirmation either way, so a student who lost the email gets it again.
  await emailService.sendWorkshopRegistered(
    email,
    {
      studentName: input.studentName.trim(),
      workshopTitle: w.title,
      whenText: formatWorkshopTime(w.startsAt, w.endsAt),
      meetingUrl: w.meetingUrl,
    },
    registrationId
  );
  return { alreadyRegistered: !!existing };
}

/* ------------------------------------------------------------------ */
/* Admin                                                               */
/* ------------------------------------------------------------------ */

export async function listAllWorkshops() {
  const rows = await db
    .select({ workshop: workshops, registrations: count(workshopRegistrations.id) })
    .from(workshops)
    .leftJoin(workshopRegistrations, eq(workshopRegistrations.workshopId, workshops.id))
    .groupBy(workshops.id)
    .orderBy(desc(workshops.startsAt));
  return rows;
}

export async function getWorkshopWithRegistrations(id: string) {
  const [w] = await db.select().from(workshops).where(eq(workshops.id, id)).limit(1);
  if (!w) return null;
  const registrations = await db
    .select()
    .from(workshopRegistrations)
    .where(eq(workshopRegistrations.workshopId, id))
    .orderBy(asc(workshopRegistrations.createdAt));
  return { workshop: w, registrations };
}

export interface WorkshopDetails {
  title: string;
  description: string | null;
  classLevel: ClassLevel | null;
  startsAt: Date;
  endsAt: Date;
  capacity: number | null;
}

const calendarDetails = (w: WorkshopDetails) => ({
  title: `Free workshop: ${w.title}`,
  batchName: "Saarthi Classes free workshop",
  topicTitle: w.description || w.title,
  startsAt: w.startsAt,
  endsAt: w.endsAt,
  teacherName: "Dravina Gupta",
});

export async function createWorkshop(input: WorkshopDetails & { createdBy: string }) {
  if (!(await getConnectedClient())) {
    throw new WorkshopError("Connect Google Calendar in Settings first, so the workshop gets a Meet link.");
  }

  // Stable id so a retry never creates a second Calendar event.
  const id = generateDeterministicUuid(`workshop:${input.title}:${input.startsAt.getTime()}`);
  const [dupe] = await db.select({ id: workshops.id, cancelledAt: workshops.cancelledAt }).from(workshops).where(eq(workshops.id, id));
  if (dupe?.cancelledAt) throw new WorkshopError("You cancelled a workshop with this title and time. Change the title or time a little.");
  if (dupe) return { id };

  const event =
    (await findCalendarEventBySessionId(id)) ??
    (await createCalendarEvent({ sessionId: id, ...calendarDetails(input) }));

  await db.insert(workshops).values({
    id,
    title: input.title,
    description: input.description,
    classLevel: input.classLevel,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    capacity: input.capacity,
    meetingUrl: event.meetUrl,
    googleEventId: event.eventId,
    createdBy: input.createdBy,
  });
  return { id };
}

async function upcomingWorkshop(id: string) {
  const [w] = await db.select().from(workshops).where(eq(workshops.id, id));
  if (!w) throw new WorkshopError("Workshop not found.");
  if (w.cancelledAt) throw new WorkshopError("This workshop is cancelled.");
  if (w.endsAt < new Date()) throw new WorkshopError("This workshop is over.");
  return w;
}

/** Changes a workshop. Returns the old time if it moved, so the people who registered can be told. */
export async function updateWorkshop(id: string, d: WorkshopDetails) {
  const w = await upcomingWorkshop(id);
  const moved = d.startsAt.getTime() !== w.startsAt.getTime() || d.endsAt.getTime() !== w.endsAt.getTime();
  if (moved && w.startsAt < new Date()) throw new WorkshopError("This workshop has started, so its time can't be changed.");
  if (moved && d.startsAt < new Date()) throw new WorkshopError("Choose a time that hasn't passed.");
  if (w.googleEventId) {
    try {
      await updateCalendarEvent(w.googleEventId, calendarDetails(d));
    } catch (err) {
      console.error("[workshops] calendar update failed:", err instanceof Error ? err.message : err);
      throw new WorkshopError("Google Calendar didn't accept the change, so nothing was changed. Try again in a minute.");
    }
  }
  await db.update(workshops).set({ ...d, updatedAt: new Date() }).where(eq(workshops.id, id));
  return { movedFrom: moved ? formatWorkshopTime(w.startsAt, w.endsAt) : null };
}

/** Cancels a workshop and takes it off the website. False if its Calendar event couldn't be removed. */
export async function cancelWorkshop(id: string) {
  const w = await upcomingWorkshop(id);
  await db.update(workshops).set({ cancelledAt: new Date(), updatedAt: new Date() }).where(eq(workshops.id, id));
  return w.googleEventId ? deleteCalendarEvent(w.googleEventId).then(() => true, () => false) : true;
}

/** Emails everyone who registered that the workshop moved (`movedFrom` is the old time) or was cancelled. */
export async function tellRegistered(id: string, movedFrom: string | null) {
  const data = await getWorkshopWithRegistrations(id);
  if (!data) return;
  const { workshop: w, registrations } = data;
  const time = formatWorkshopTime(w.startsAt, w.endsAt);
  await sendOneByOne(registrations, (r) =>
    emailService.sendNotice(
      r.email,
      `${movedFrom ? "New time" : "Cancelled"}: ${w.title}`,
      movedFrom
        ? {
            eyebrow: "Free workshop",
            heading: "The workshop has a new time",
            name: r.studentName,
            lines: ["Your seat is safe, and the Meet link is the same."],
            rows: [["Workshop", w.title], ["Was", movedFrom], ["Now", time]],
            button: w.meetingUrl ? { href: w.meetingUrl, label: "Open the Meet link" } : undefined,
          }
        : {
            eyebrow: "Free workshop",
            heading: "This workshop is cancelled",
            name: r.studentName,
            lines: [`We're sorry: “${w.title}” on ${time} won't take place.`],
            button: { href: appUrl("/workshops"), label: "See other workshops" },
          },
      movedFrom ? "workshop_moved" : "workshop_cancelled",
      "workshop_registration",
      r.id
    )
  );
}

export async function setWorkshopPublished(id: string, isPublished: boolean) {
  await db.update(workshops).set({ isPublished, updatedAt: new Date() }).where(eq(workshops.id, id));
}

export async function setAttendance(registrationId: string, attended: boolean) {
  await db
    .update(workshopRegistrations)
    .set({ attended, updatedAt: new Date() })
    .where(eq(workshopRegistrations.id, registrationId));
}

export async function sendWorkshopReminders(id: string) {
  const data = await getWorkshopWithRegistrations(id);
  if (!data) throw new WorkshopError("Workshop not found.");
  const { workshop: w, registrations } = data;
  const whenText = formatWorkshopTime(w.startsAt, w.endsAt);
  const sent = await sendOneByOne(registrations, (r) =>
    emailService.sendWorkshopReminder(
      r.email,
      { studentName: r.studentName, workshopTitle: w.title, whenText, meetingUrl: w.meetingUrl },
      r.id
    )
  );
  await db.update(workshops).set({ remindersSentAt: new Date() }).where(eq(workshops.id, id));
  return { sent, total: registrations.length };
}

/** After the workshop: invite registrants (optionally only those who attended) to join a batch. */
export async function sendJoinInvites(id: string, onlyAttended: boolean) {
  const data = await getWorkshopWithRegistrations(id);
  if (!data) throw new WorkshopError("Workshop not found.");
  const { workshop: w } = data;
  const targets = data.registrations.filter((r) => !onlyAttended || r.attended);
  const sent = await sendOneByOne(targets, (r) =>
    emailService.sendWorkshopJoinInvite(
      r.email,
      {
        studentName: r.studentName,
        workshopTitle: w.title,
        joinUrl: appUrl(`/join?workshop=${w.id}&class=${r.classLevel}`),
      },
      r.id
    )
  );
  await db.update(workshops).set({ joinInvitesSentAt: new Date() }).where(eq(workshops.id, id));
  return { sent, total: targets.length };
}
