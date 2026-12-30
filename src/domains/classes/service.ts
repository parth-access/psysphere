import { and, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/db";
import { attendance } from "@/db/schema/academic/attendance";
import { classRecordings } from "@/db/schema/academic/classRecordings";
import { classSessions } from "@/db/schema/academic/classSessions";
import { batches } from "@/db/schema/core/batches";
import { profiles } from "@/db/schema/core/profiles";
import { formatIST } from "@/lib/ids";
import { UserError } from "@/server/errors";
import {
  createCalendarEvent,
  deleteCalendarEvent,
  findCalendarEventBySessionId,
  generateDeterministicUuid,
  getConnectedClient,
  updateCalendarEvent,
} from "@/server/integrations/google";
import { sendOneByOne } from "../email/bulk";
import { emailService } from "../email/service";
import { appUrl } from "../joining/tokens";
import { studentsIn } from "../users/audience";

type Viewer = { id: string; role: string };
export type ClassDetails = { title: string; topicTitle: string; startsAt: Date; endsAt: Date };

const WEEK = 7 * 86_400_000;
const when = (d: Date) => formatIST(d, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** A batch this person may run classes for, with its teacher. */
async function batchFor(me: Viewer, batchId: string) {
  const [row] = await db
    .select({ batch: batches, teacher: { id: profiles.id, name: profiles.fullName, isActive: profiles.isActive } })
    .from(batches)
    .leftJoin(profiles, eq(profiles.id, batches.teacherId))
    .where(eq(batches.id, batchId));
  if (!row || (me.role !== "admin" && row.batch.teacherId !== me.id)) throw new UserError("You don't teach that batch.");
  return row;
}

/** A class this person runs. */
async function classFor(me: Viewer, sessionId: string) {
  const [session] = await db.select().from(classSessions).where(eq(classSessions.id, sessionId));
  if (!session) throw new UserError("Class not found.");
  const { batch, teacher } = await batchFor(me, session.batchId);
  if (session.status === "cancelled") throw new UserError("This class is already cancelled.");
  return { session, batch, teacher };
}

/** True when the batch already has another class starting at that moment. */
async function clashes(batchId: string, startsAt: Date, exceptId?: string) {
  const [row] = await db
    .select({ id: classSessions.id })
    .from(classSessions)
    .where(
      and(
        eq(classSessions.batchId, batchId),
        eq(classSessions.startsAt, startsAt),
        ne(classSessions.status, "cancelled"),
        exceptId ? ne(classSessions.id, exceptId) : undefined
      )
    )
    .limit(1);
  return !!row;
}

/** The same ID each time for one batch and start time, so trying again never makes a second Calendar event. */
async function newSessionId(batchId: string, startsAt: Date) {
  const key = `${batchId}:${startsAt.getTime()}`;
  // A class that was cancelled or moved away from this time still holds the first ID.
  for (let n = 0; ; n++) {
    const id = generateDeterministicUuid(n ? `${key}:${n}` : key);
    const [taken] = await db.select({ id: classSessions.id }).from(classSessions).where(eq(classSessions.id, id));
    if (!taken) return id;
  }
}

/** One class with its own Calendar event and Meet link. False if the batch already has a class then. */
async function addClass(batch: { id: string; name: string }, teacher: { id: string; name: string }, d: ClassDetails) {
  if (await clashes(batch.id, d.startsAt)) return false;
  const id = await newSessionId(batch.id, d.startsAt);
  const found = await findCalendarEventBySessionId(id);
  const event = found?.meetUrl ? found : await createCalendarEvent({ ...d, sessionId: id, batchName: batch.name, teacherName: teacher.name });
  try {
    await db.insert(classSessions).values({
      ...d, id, batchId: batch.id, teacherId: teacher.id, status: "scheduled", meetingUrl: event.meetUrl!, googleEventId: event.eventId,
    });
  } catch (err) {
    if (!found) await deleteCalendarEvent(event.eventId).catch(() => console.error(`[classes] Calendar event ${event.eventId} was left behind`));
    throw err;
  }
  return true;
}

/** Schedules a class, or the same class every week for `weeks` weeks. Says how many were added and which were not. */
export async function scheduleClasses(me: Viewer, batchId: string, first: ClassDetails, weeks: number) {
  const { batch, teacher } = await batchFor(me, batchId);
  if (!batch.isActive) throw new UserError("This batch is closed. Reopen it to schedule classes.");
  if (!teacher?.isActive) throw new UserError("This batch's teacher is missing or switched off. Choose a teacher on the batch's page first.");
  if (!(await getConnectedClient())) {
    throw new UserError(me.role === "admin" ? "Google Calendar isn't connected. Connect it in Settings first." : "Google Calendar isn't connected. Ask the admin to connect it.");
  }

  let added = 0;
  const skipped: string[] = [];
  for (let i = 0; i < weeks; i++) {
    // India has no clock changes, so a week later is always the same time of day.
    const d = { ...first, startsAt: new Date(first.startsAt.getTime() + i * WEEK), endsAt: new Date(first.endsAt.getTime() + i * WEEK) };
    try {
      if (await addClass(batch, teacher, d)) added++;
      else skipped.push(when(d.startsAt));
    } catch (err) {
      console.error("[classes] scheduling failed:", err instanceof Error ? err.message : err);
      throw new UserError(
        added
          ? `${added} of ${weeks} classes were added, then Google Calendar stopped answering. Send the same form again to add the rest.`
          : "Google Calendar didn't accept the class. Try again, or check the connection in Settings."
      );
    }
  }
  return { added, skipped };
}

/** Changes a class. Returns the old time if it moved, so students can be told. */
export async function updateClass(me: Viewer, sessionId: string, d: ClassDetails, now = new Date()) {
  const { session, batch, teacher } = await classFor(me, sessionId);
  const moved = d.startsAt.getTime() !== session.startsAt.getTime() || d.endsAt.getTime() !== session.endsAt.getTime();
  if (session.endsAt <= now || session.status === "completed") throw new UserError("This class is over, so it can't be changed.");
  if (moved && session.startsAt <= now) throw new UserError("This class has started, so its time can't be changed.");
  if (moved && d.startsAt <= now) throw new UserError("Choose a time that hasn't passed.");
  if (moved && (await clashes(session.batchId, d.startsAt, sessionId))) throw new UserError("This batch already has a class at that time.");

  if (session.googleEventId) {
    try {
      await updateCalendarEvent(session.googleEventId, { ...d, batchName: batch.name, teacherName: teacher?.name ?? null });
    } catch (err) {
      console.error("[classes] calendar update failed:", err instanceof Error ? err.message : err);
      throw new UserError("Google Calendar didn't accept the change, so nothing was changed. Try again in a minute.");
    }
  }
  await db.update(classSessions).set({ ...d, updatedAt: new Date() }).where(eq(classSessions.id, sessionId));
  return { batchId: batch.id, batchName: batch.name, movedFrom: moved ? session.startsAt : null };
}

/**
 * Cancels a class, or marks a past one as never held, so it stops counting in attendance and reports.
 * `tellStudents` is false once it's over.
 */
export async function cancelClass(me: Viewer, sessionId: string, now = new Date()) {
  const { session, batch } = await classFor(me, sessionId);
  const [recording] = await db
    .select({ id: classRecordings.id })
    .from(classRecordings)
    .where(and(eq(classRecordings.sessionId, sessionId), inArray(classRecordings.status, ["processing", "ready"])))
    .limit(1);
  if (recording) throw new UserError("This class has a recording, so it can't be cancelled.");

  await db.transaction(async (tx) => {
    await tx.update(classSessions).set({ status: "cancelled", updatedAt: new Date() }).where(eq(classSessions.id, sessionId));
    await tx.delete(attendance).where(eq(attendance.sessionId, sessionId));
  });
  let calendarCleared = true;
  if (session.googleEventId) {
    calendarCleared = await deleteCalendarEvent(session.googleEventId).then(() => true, () => false);
  }
  return { batchId: batch.id, batchName: batch.name, title: session.title, startsAt: session.startsAt, tellStudents: session.endsAt > now, calendarCleared };
}

/** Emails a batch's students that a class moved or was cancelled. */
export async function tellStudents(batchId: string, c: { batchName: string; title: string; from: Date; to: Date | null }) {
  const students = await studentsIn(batchId);
  const heading = c.to ? "Your class has moved" : "Your class is cancelled";
  return sendOneByOne(students, (s) =>
    emailService.sendNotice(
      s.email,
      `${c.to ? "Class moved" : "Class cancelled"}: ${c.title}`,
      {
        eyebrow: "Class update",
        heading,
        name: s.name,
        lines: [c.to ? "The time of this class has changed. The Meet link is the same." : `The class on ${when(c.from)} won't take place.`],
        rows: [["Class", c.title], ["Batch", c.batchName], ...(c.to ? ([["Was", when(c.from)], ["Now", when(c.to)]] as [string, string][]) : [])],
        button: { href: appUrl("/dashboard/my-classes"), label: "See my classes" },
      },
      c.to ? "class_moved" : "class_cancelled",
      "batch",
      batchId
    )
  );
}
