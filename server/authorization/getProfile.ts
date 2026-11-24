import { createClient } from "@/src/domains/auth/server";
import { db } from "@/db";
import { profiles } from "../../db/schema";
import { eq } from "drizzle-orm";
import { cache } from "react";

/**
 * The logged-in user for this request, or null. The token's signature is checked locally, so this costs no
 * round trip to Supabase. A switched-off account is still caught, by the profile's isActive check.
 */
export const getSessionUser = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return data?.claims ? { id: data.claims.sub, email: data.claims.email } : null;
});

export const getProfile = cache(async () => {
  const user = await getSessionUser();
  const userId = user?.id;
  if (!userId) {
    return null;
  }
  const [profile] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.id, userId))
    .limit(1);
  return profile || null;
});

export const requireProfile = async () => {
  const profile = await getProfile();
  if (!profile) {
    throw new Error("Profile not found");
  }
  if (!profile.isActive) {
    throw new Error("Profile is deactivated");
  }
  return profile;
};
