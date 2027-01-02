/** Scheduling, moving and cancelling classes, on a throwaway local database with a stand-in Google Calendar. */
import { after, before, beforeEach, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createTestDatabase, hasLocalPostgres } from "@/src/testing/database";

let database: Awaited<ReturnType<typeof createTestDatabase>> | undefined;
let classes: typeof import("./service");
/** What's in the stand-in calendar: event ID to start time. */
let calendar = new Map<string, string>();
let googleDown = false;
let emails: string[] = [];

const json = (body: unknown, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function standInGoogle(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input instanceof Request ? input.url : input));
  assert.equal(url.pathname.startsWith("/calendar/v3/"), true, `Unexpected request to ${url}`);
  if (googleDown) return json({ error: { message: "down" } }, 400);
  const id = url.pathname.split("/events/")[1];
  if (init?.method === "DELETE") return calendar.delete(id) ? json(null, 204) : json({}, 410);
  if (!init?.method || init.method === "GET") return json({ items: [] });
  const body = JSON.parse(String(init.body));
  const eventId = id ?? randomUUID();
  calendar.set(eventId, body.start.dateTime);
  return json({ id: eventId, hangoutLink: "https://meet.google.com/abc-defg-hij" });
}

before(async () => {
  if (!(await hasLocalPostgres())) return;
  database = await createTestDatabase();
  Object.assign(process.env, { DATABASE_URL: database.url, GOOGLE_CLIENT_ID: "test", GOOGLE_CLIENT_SECRET: "test", GOOGLE_CALENDAR_ACCOUNT: "cal@example.com", APP_URL: "http://localhost:3000" });
  const { google } = await import("@/server/integrations/googleApis");
  google._options = { fetchImplementation: standInGoogle as typeof fetch, retry: false };
  classes = await import("./service");
  const { emailService } = await import("../email/service");
  emailService.sendHtmlEmail = async (to, _subject, _html, _from, options) => {
    emails.push(`${options?.type}:${to}`);
    return { success: true, data: { id: "test" } };
  };
});

beforeEach(async () => {
  calendar = new Map();
  googleDown = false;
  emails = [];
  if (!database) return;
  await database.sql`truncate auth.users, batches, google_credentials cascade`;
  await database.sql`insert into google_credentials (account_email, access_token, refresh_token, expires_at, scopes) values ('cal@example.com', 'x', 'x', now() + interval '1 hour', '')`;
});

after(() => database?.drop());

function flow(name: string, run: () => Promise<void>) {
  test(name, async (t: TestContext) => {
    if (!database) return t.skip("Postgres isn't running on this computer");
    await run();
  });
}

async function person(role: string, email: string) {
  const id = randomUUID();
  await database!.sql`insert into auth.users (id, email) values (${id}, ${email})`;
  await database!.sql`insert into profiles (id, role, full_name, email) values (${id}, ${role}, ${email}, ${email})`;
  return { id, role };
}

async function setup() {
  const teacher = await person("teacher", "teacher@example.com");
  const student = await person("student", "asha@example.com");
  const [b] = await database!.sql`insert into batches (name, class_level, academic_year, teacher_id, is_active) values ('Evening', 'class_11', '2026-27', ${teacher.id}, true) returning id`;
  await database!.sql`insert into student_profiles (profile_id, admission_number) values (${student.id}, 'S-1')`;
  await database!.sql`insert into enrollments (batch_id, student_profile_id, status) values (${b.id}, ${student.id}, 'active')`;
  return { teacher, student, batchId: b.id as string };
}

const HOUR = 3_600_000;
const at = (hoursAhead: number) => {
  const startsAt = new Date(Math.floor(Date.now() / HOUR) * HOUR + hoursAhead * HOUR);
  return { title: "Memory", topicTitle: "Forgetting", startsAt, endsAt: new Date(startsAt.getTime() + HOUR) };
};
const rows = () => database!.sql`select id, status, starts_at from class_sessions order by starts_at`;

flow("a weekly class is added once per week, and sending the form again adds nothing", async () => {
  const { teacher, batchId } = await setup();
  assert.deepEqual(await classes.scheduleClasses(teacher, batchId, at(24), 4), { added: 4, skipped: [] });
  assert.equal(calendar.size, 4);
  const again = await classes.scheduleClasses(teacher, batchId, at(24), 4);
  assert.deepEqual([again.added, again.skipped.length, calendar.size], [0, 4, 4]);
  const other = await person("teacher", "other@example.com");
  await assert.rejects(classes.scheduleClasses(other, batchId, at(48), 1), /don't teach/);
});

flow("moving a class moves its calendar event and frees the old time; if Google refuses, nothing changes", async () => {
  const { teacher, batchId } = await setup();
  await classes.scheduleClasses(teacher, batchId, at(24), 1);
  const [{ id }] = await rows();

  googleDown = true;
  await assert.rejects(classes.updateClass(teacher, id, at(30)), /nothing was changed/);
  assert.equal((await rows())[0].starts_at.getTime(), at(24).startsAt.getTime());
  googleDown = false;

  await assert.rejects(classes.updateClass(teacher, id, at(-2)), /hasn't passed/);
  const r = await classes.updateClass(teacher, id, at(30));
  assert.equal(r.movedFrom?.getTime(), at(24).startsAt.getTime());
  assert.deepEqual([...calendar.values()], [at(30).startsAt.toISOString()]);
  assert.equal((await classes.updateClass(teacher, id, { ...at(30), title: "New title" })).movedFrom, null);

  assert.equal((await classes.scheduleClasses(teacher, batchId, at(24), 1)).added, 1, "the old time can be used again");
  await assert.rejects(classes.updateClass(teacher, id, at(24)), /already has a class/);
});

flow("cancelling clears the calendar and attendance, and only students in the batch are told", async () => {
  const { teacher, student, batchId } = await setup();
  await person("student", "elsewhere@example.com");
  await classes.scheduleClasses(teacher, batchId, at(24), 1);
  const [{ id }] = await rows();
  await database!.sql`insert into attendance (session_id, student_profile_id, status) values (${id}, ${student.id}, 'absent')`;

  const c = await classes.cancelClass(teacher, id);
  assert.deepEqual([c.tellStudents, c.calendarCleared, calendar.size], [true, true, 0]);
  assert.equal((await database!.sql`select 1 from attendance`).length, 0);
  await classes.tellStudents(c.batchId, { batchName: c.batchName, title: c.title, from: c.startsAt, to: null });
  assert.deepEqual(emails, ["class_cancelled:asha@example.com"]);
  await assert.rejects(classes.cancelClass(teacher, id), /already cancelled/);
  assert.equal((await classes.scheduleClasses(teacher, batchId, at(24), 1)).added, 1, "a new class can take its place");
});
