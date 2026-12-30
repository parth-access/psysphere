"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { batches } from "@/db/schema/core/batches";
import { enrollments } from "@/db/schema/core/enrollments";
import { profiles } from "@/db/schema/core/profiles";
import { studentProfiles } from "@/db/schema/core/studentProfiles";
import { requireRole } from "@/server/authorization/requireRole";
import { UserError } from "@/server/errors";
import { fields, formResult, type FormState } from "@/server/formResult";

const detailsSchema = z.object({
  name: z.string().min(1, "Enter the batch name").max(100, "Keep the name under 100 letters"),
  academicYear: z.string().min(1, "Enter the academic year").max(20, "Keep the year under 20 letters"),
  schedule: z.string().max(500, "Keep the timings under 500 letters").transform((v) => v || null),
  teacherId: z.guid("Choose a teacher"),
});

const joiningSchema = z.object({
  capacity: z.string().transform((v) => (v ? Number(v) : null)).pipe(z.number("Enter the seats as a number").int("Enter whole seats").positive("There must be at least one seat").nullable()),
  joinMode: z.enum(["approval", "open"]),
});

function refresh() {
  revalidatePath("/dashboard", "layout");
  revalidatePath("/join");
}

async function assertActiveTeacher(id: string) {
  const [teacher] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.id, id), eq(profiles.role, "teacher"), eq(profiles.isActive, true)));
  if (!teacher) throw new UserError("That teacher's account is switched off. Choose another teacher.");
}

async function updateBatch(id: string, values: Partial<typeof batches.$inferInsert>) {
  const [row] = await db.update(batches).set({ ...values, updatedAt: new Date() }).where(eq(batches.id, id)).returning({ name: batches.name });
  if (!row) throw new UserError("Batch not found.");
  refresh();
  return row.name;
}

const batchIdFrom = (fd: FormData) => z.guid().parse(fd.get("batchId"));

export async function createBatchAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    await requireRole(["admin"]);
    const v = detailsSchema.extend(joiningSchema.shape).extend({ classLevel: z.enum(["class_11", "class_12"]) }).parse(fields(fd));
    await assertActiveTeacher(v.teacherId);
    await db.insert(batches).values({ ...v, isActive: true });
    refresh();
    return `${v.name} is ready.`;
  });
}

export async function updateBatchAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    await requireRole(["admin"]);
    const v = detailsSchema.parse(fields(fd));
    await assertActiveTeacher(v.teacherId);
    await updateBatch(batchIdFrom(fd), v);
    return "Saved.";
  });
}

/** Seats and joining rules for a batch (shown on the website's /join page). */
export async function updateBatchJoiningAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    await requireRole(["admin"]);
    const v = joiningSchema.parse(fields(fd));
    await updateBatch(batchIdFrom(fd), { ...v, acceptingStudents: fd.get("acceptingStudents") === "on" });
    return "Saved.";
  });
}

/** A closed batch takes no new students, payments or classes. Its students keep their old classes and files. */
export async function setBatchOpenAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    await requireRole(["admin"]);
    const isActive = fd.get("open") === "1";
    const name = await updateBatch(batchIdFrom(fd), { isActive });
    return isActive ? `${name} is running again.` : `${name} is closed.`;
  });
}

/** Puts a student in a batch without a payment, or back in one they left. */
export async function enrollStudentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    await requireRole(["admin"]);
    const batchId = batchIdFrom(fd);
    const studentProfileId = z.guid("Choose a student").parse(fd.get("studentProfileId"));
    const [[batch], [student]] = await Promise.all([
      db.select({ isActive: batches.isActive }).from(batches).where(eq(batches.id, batchId)),
      db
        .select({ name: profiles.fullName })
        .from(profiles)
        .innerJoin(studentProfiles, eq(studentProfiles.profileId, profiles.id))
        .where(and(eq(profiles.id, studentProfileId), eq(profiles.role, "student"), eq(profiles.isActive, true))),
    ]);
    if (!batch?.isActive) throw new UserError("This batch is closed.");
    if (!student) throw new UserError("That student's account is switched off.");

    const now = new Date();
    const [placed] = await db
      .insert(enrollments)
      .values({ batchId, studentProfileId, status: "active", enrolledAt: now })
      .onConflictDoUpdate({
        target: [enrollments.studentProfileId, enrollments.batchId],
        set: { status: "active", enrolledAt: now, leftAt: null, paidUntil: null, feeRemindedAt: null, updatedAt: now },
        setWhere: eq(enrollments.status, "dropped"),
      })
      .returning({ id: enrollments.id });
    if (!placed) throw new UserError(`${student.name} is already in this batch.`);
    refresh();
    return `${student.name} is in the batch. Set their fee due date on their page.`;
  });
}

export async function removeStudentFromBatchAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    await requireRole(["admin"]);
    const [row] = await db
      .update(enrollments)
      .set({ status: "dropped", leftAt: new Date(), updatedAt: new Date() })
      .where(and(eq(enrollments.id, z.guid().parse(fd.get("enrollmentId"))), eq(enrollments.status, "active")))
      .returning({ id: enrollments.id });
    if (!row) throw new UserError("They've already left this batch.");
    refresh();
    return "Removed.";
  });
}
