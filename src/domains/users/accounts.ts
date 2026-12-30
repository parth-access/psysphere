import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { profiles } from "@/db/schema/core/profiles";
import { UserError } from "@/server/errors";

/**
 * Switches a student's or teacher's account on or off. Off, they can't log in, and pages they have open stop working;
 * nothing is deleted. Admin accounts can't be switched off here, so nobody can lock everyone out.
 */
export async function setAccountActive(profileId: string, isActive: boolean) {
  const [p] = await db
    .update(profiles)
    .set({ isActive, updatedAt: new Date() })
    .where(and(eq(profiles.id, profileId), inArray(profiles.role, ["student", "teacher"])))
    .returning({ name: profiles.fullName });
  if (!p) throw new UserError("That account can't be switched on or off.");
  return p.name;
}
