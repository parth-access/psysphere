import { db } from "@/db";
import { profiles } from "@/db/schema/core/profiles";
import { studentProfiles } from "@/db/schema/core/studentProfiles";
import { enrollments } from "@/db/schema/core/enrollments";
import { contains } from "@/db/search";
import { and, asc, count, eq, inArray, sql } from "drizzle-orm";

export class UserRepository {
  /** One page of students by name, and how many match in all. */
  async findStudents(page: number, pageSize: number, filter: { q: string; batchId?: string; isActive?: boolean }) {
    const where = and(
      eq(profiles.role, "student"),
      contains(filter.q, profiles.fullName, profiles.email, profiles.phone, studentProfiles.admissionNumber, studentProfiles.guardianName, studentProfiles.guardianPhone),
      filter.isActive === undefined ? undefined : eq(profiles.isActive, filter.isActive),
      filter.batchId
        ? inArray(
            profiles.id,
            db.select({ id: enrollments.studentProfileId }).from(enrollments).where(and(eq(enrollments.batchId, filter.batchId), eq(enrollments.status, "active")))
          )
        : undefined
    );
    const [rows, total] = await Promise.all([
      db.select({
        id: profiles.id,
        fullName: profiles.fullName,
        email: profiles.email,
        phone: profiles.phone,
        isActive: profiles.isActive,
        admissionNumber: studentProfiles.admissionNumber,
        enrollmentDate: studentProfiles.enrollmentDate
      })
        .from(profiles)
        .leftJoin(studentProfiles, eq(profiles.id, studentProfiles.profileId))
        .where(where)
        .orderBy(sql`lower(${profiles.fullName})`, profiles.id)
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      db.select({ n: count() }).from(profiles).leftJoin(studentProfiles, eq(profiles.id, studentProfiles.profileId)).where(where),
    ]);
    return { rows, total: total[0].n };
  }

  async findAllTeachers() {
    return await db.select()
      .from(profiles)
      .where(eq(profiles.role, "teacher"))
      .orderBy(asc(profiles.fullName));
  }
}

export const userRepository = new UserRepository();
export const studentRepository = userRepository;
export const teacherRepository = userRepository;
