import { db } from "@/db";
import { profiles } from "@/db/schema/core/profiles";
import { studentProfiles } from "@/db/schema/core/studentProfiles";
import { eq, sql } from "drizzle-orm";

export class UserRepository {
  /** One page of students by name, and how many there are in all. */
  async findStudents(page: number, pageSize: number) {
    const [rows, total] = await Promise.all([
      db.select({
        id: profiles.id,
        fullName: profiles.fullName,
        email: profiles.email,
        role: profiles.role,
        admissionNumber: studentProfiles.admissionNumber,
        enrollmentDate: studentProfiles.enrollmentDate
      })
        .from(profiles)
        .leftJoin(studentProfiles, eq(profiles.id, studentProfiles.profileId))
        .where(eq(profiles.role, "student"))
        .orderBy(sql`lower(${profiles.fullName})`, profiles.id)
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      db.$count(profiles, eq(profiles.role, "student")),
    ]);
    return { rows, total };
  }

  async findAllTeachers() {
    return await db.select()
      .from(profiles)
      .where(eq(profiles.role, "teacher"));
  }
}

export const userRepository = new UserRepository();
export const studentRepository = userRepository;
export const teacherRepository = userRepository;
