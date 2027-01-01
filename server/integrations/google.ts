import { google } from "@/server/integrations/googleApis";
import { db } from "@/db";
import { googleCredentials } from "@/db/schema/system/googleCredentials";
import { eq } from "drizzle-orm";
import crypto from "crypto";
import { appUrl } from "@/src/domains/joining/tokens";

export class GoogleIntegrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GoogleIntegrationError";
  }
}

/** How long one call to Google may take before it counts as failed. */
export const GOOGLE_TIMEOUT_MS = 15_000;

/** The one Google account allowed to connect; events and Meet links are created in its calendar. */
export function calendarAccount(): string {
  return (process.env.GOOGLE_CALENDAR_ACCOUNT || "classes.saarthilife@gmail.com").toLowerCase();
}

/**
 * Helper to generate a deterministic UUID (UUID v5 concept using SHA-256)
 * to establish stable identity across retries.
 */
export function generateDeterministicUuid(key: string): string {
  const hash = crypto.createHash("sha256").update(key).digest("hex");
  return [
    hash.substring(0, 8),
    hash.substring(8, 12),
    hash.substring(12, 16),
    hash.substring(16, 20),
    hash.substring(20, 32),
  ].join("-");
}

/**
 * Constructs a fresh Google OAuth2 client.
 */
export function getOAuth2Client() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI || appUrl("/api/integrations/google/callback");

  if (!clientId || !clientSecret) {
    throw new GoogleIntegrationError(
      "Google OAuth client credentials are not configured on the server."
    );
  }

  // The timeout covers every Google call made through this client, so a slow Google can't hang a page.
  return new google.auth.OAuth2({ clientId, clientSecret, redirectUri, transporterOptions: { timeout: GOOGLE_TIMEOUT_MS } });
}

/** Read-only access to the institute account's Meet calls: who joined each class and when. */
export const MEET_SCOPE = "https://www.googleapis.com/auth/meetings.space.readonly";

/** True when the stored connection was made with Meet access (older connections need reconnecting once). */
export function hasMeetScope(scopes: string | null | undefined) {
  return (scopes ?? "").split(/\s+/).includes(MEET_SCOPE);
}

/** Only the files this app creates in the institute's Drive, which is where class recordings go. */
export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";

/** True when the stored connection was made with Drive access (older connections need reconnecting once). */
export function hasDriveScope(scopes: string | null | undefined) {
  return (scopes ?? "").split(/\s+/).includes(DRIVE_SCOPE);
}

/**
 * Generates the Google OAuth authorization URL.
 * Uses least privilege scopes: calendar.events instead of full calendar, read-only Meet, and only the app's own Drive files.
 */
export function getAuthorizationUrl(state: string) {
  const oauth2Client = getOAuth2Client();
  return oauth2Client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: [
      "https://www.googleapis.com/auth/calendar.events",
      "https://www.googleapis.com/auth/userinfo.email",
      MEET_SCOPE,
      DRIVE_SCOPE,
    ],
    state,
  });
}

/**
 * Google sign-in that only tells us who the person is (account ID and email). Used both to link a student's
 * Google account and to log in with it; the state's prefix ("link." or "login.") tells the callback which.
 */
export function getIdentityUrl(state: string) {
  return getOAuth2Client().generateAuthUrl({
    access_type: "online",
    prompt: "select_account",
    scope: ["openid", "email"],
    state,
  });
}

/** Reads the Google account ID and email from a sign-in made with getIdentityUrl. */
export async function identifyGoogleUser(code: string) {
  const client = getOAuth2Client();
  const { tokens } = await client.getToken(code);
  if (!tokens.id_token) throw new GoogleIntegrationError("Google didn't say which account you chose. Try again.");
  const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: process.env.GOOGLE_CLIENT_ID });
  const payload = ticket.getPayload();
  if (!payload?.sub) throw new GoogleIntegrationError("Google didn't say which account you chose. Try again.");
  return { id: payload.sub, email: payload.email?.toLowerCase() ?? null };
}

/**
 * Exchanges the code for OAuth tokens and retrieves the account email.
 * Enforces authorized email exactly matches GOOGLE_CALENDAR_ACCOUNT, case-insensitively.
 */
export async function exchangeCode(code: string) {
  const oauth2Client = getOAuth2Client();
  try {
    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);

    const oauth2 = google.oauth2({ version: "v2", auth: oauth2Client });
    const userInfo = await oauth2.userinfo.get();
    const email = userInfo.data.email;

    if (!email) {
      throw new GoogleIntegrationError("Could not retrieve user email from Google.");
    }

    const expectedAccount = calendarAccount();
    if (email.toLowerCase() !== expectedAccount) {
      throw new GoogleIntegrationError(
        `Unauthorized Google Account: This Saarthi Classes installation is strictly locked to "${expectedAccount}". Access denied for "${email}".`
      );
    }

    if (!tokens.refresh_token) {
      // Check if we already have a refresh token stored for this email
      const [existing] = await db
        .select()
        .from(googleCredentials)
        .where(eq(googleCredentials.accountEmail, email.toLowerCase()))
        .limit(1);

      if (existing?.refreshToken) {
        tokens.refresh_token = existing.refreshToken;
      } else {
        throw new GoogleIntegrationError(
          "No refresh token returned by Google. If already connected, please disconnect/revoke access and try again."
        );
      }
    }

    return {
      email: email.toLowerCase(),
      tokens,
    };
  } catch (error: any) {
    throw new GoogleIntegrationError(error.message || "Failed to exchange Google authorization code.");
  }
}

/**
 * Returns a fully configured Google OAuth2 client loaded with stored credentials,
 * with automatic database syncing of refreshed access tokens and refresh tokens.
 * Accurately models the integration as a singleton institutional connection.
 */
export async function getConnectedClient() {
  const expectedEmail = calendarAccount();
  const [creds] = await db
    .select()
    .from(googleCredentials)
    .where(eq(googleCredentials.accountEmail, expectedEmail.toLowerCase()))
    .limit(1);

  if (!creds) {
    return null;
  }

  const oauth2Client = getOAuth2Client();
  oauth2Client.setCredentials({
    access_token: creds.accessToken,
    refresh_token: creds.refreshToken,
    expiry_date: creds.expiresAt ? creds.expiresAt.getTime() : undefined,
  });

  // Automatically persist newly refreshed access tokens and/or refresh tokens back to the database
  oauth2Client.on("tokens", async (newTokens) => {
    try {
      const updateData: Record<string, any> = {
        updatedAt: new Date(),
      };

      if (newTokens.access_token) {
        updateData.accessToken = newTokens.access_token;
        updateData.expiresAt = newTokens.expiry_date ? new Date(newTokens.expiry_date) : null;
      }

      if (newTokens.refresh_token) {
        updateData.refreshToken = newTokens.refresh_token;
      }

      if (newTokens.access_token || newTokens.refresh_token) {
        await db
          .update(googleCredentials)
          .set(updateData)
          .where(eq(googleCredentials.id, creds.id));
      }
    } catch (err) {
      console.error("Failed to automatically update refreshed Google tokens in db:", err);
    }
  });

  return {
    client: oauth2Client,
    email: creds.accountEmail,
    scopes: creds.scopes,
  };
}

type EventDetails = { title: string; batchName: string; topicTitle: string; startsAt: Date; endsAt: Date; teacherName: string | null };

const eventBody = (e: EventDetails) => ({
  summary: e.title,
  description: `Cohort Batch: ${e.batchName}\nTopic: ${e.topicTitle}${e.teacherName ? `\nInstructor: ${e.teacherName}` : ""}`,
  start: { dateTime: e.startsAt.toISOString(), timeZone: "Asia/Kolkata" },
  end: { dateTime: e.endsAt.toISOString(), timeZone: "Asia/Kolkata" },
});

/** Changes an event's words and time. Its Meet link stays the same. */
export async function updateCalendarEvent(eventId: string, details: EventDetails) {
  const connection = await getConnectedClient();
  if (!connection) throw new GoogleIntegrationError("Google Calendar is not connected.");
  await google.calendar({ version: "v3", auth: connection.client }).events.patch({ calendarId: "primary", eventId, requestBody: eventBody(details) });
}

/**
 * Creates a Google Calendar event with Google Meet conference capabilities.
 * Operates deterministically on a per-request basis with stable error resilience.
 * Uses extended properties for precise idempotency.
 */
export async function createCalendarEvent(params: EventDetails & { sessionId: string }) {
  const connection = await getConnectedClient();
  if (!connection) {
    throw new GoogleIntegrationError("Google Calendar is not connected.");
  }

  const calendar = google.calendar({ version: "v3", auth: connection.client });

  const requestBody = {
    ...eventBody(params),
    extendedProperties: {
      private: {
        saarthiSessionId: params.sessionId,
      },
    },
    conferenceData: {
      createRequest: {
        requestId: params.sessionId,
        conferenceSolutionKey: {
          type: "hangoutsMeet",
        },
      },
    },
  };

  try {
    const response = await calendar.events.insert({
      calendarId: "primary",
      conferenceDataVersion: 1,
      requestBody,
    });

    const event = response.data;
    const eventId = event.id;
    let meetUrl: string | null = null;

    if (event.conferenceData?.entryPoints) {
      const meetEntryPoint = event.conferenceData.entryPoints.find(
        (ep) => ep.entryPointType === "video"
      );
      if (meetEntryPoint?.uri) {
        meetUrl = meetEntryPoint.uri;
      }
    }

    if (!meetUrl && event.hangoutLink) {
      meetUrl = event.hangoutLink;
    }

    if (!meetUrl) {
      throw new GoogleIntegrationError(
        "Google Calendar event created, but Google Meet link was not generated. Please try again."
      );
    }

    return {
      eventId: eventId!,
      meetUrl,
    };
  } catch (error: any) {
    throw new GoogleIntegrationError(
      error.message || "Failed to schedule Google Calendar event or generate Google Meet."
    );
  }
}

/**
 * Searches Google Calendar for an existing event matching the given Saarthi Classes session ID.
 */
export async function findCalendarEventBySessionId(sessionId: string) {
  const connection = await getConnectedClient();
  if (!connection) {
    throw new GoogleIntegrationError("Google Calendar is not connected.");
  }

  const calendar = google.calendar({ version: "v3", auth: connection.client });
  try {
    const response = await calendar.events.list({
      calendarId: "primary",
      privateExtendedProperty: [`saarthiSessionId=${sessionId}`],
      singleEvents: true,
    });

    const items = response.data.items || [];
    if (items.length > 0) {
      const event = items[0];
      let meetUrl: string | null = null;

      if (event.conferenceData?.entryPoints) {
        const meetEntryPoint = event.conferenceData.entryPoints.find(
          (ep: any) => ep.entryPointType === "video"
        );
        if (meetEntryPoint?.uri) {
          meetUrl = meetEntryPoint.uri;
        }
      }

      if (!meetUrl && event.hangoutLink) {
        meetUrl = event.hangoutLink;
      }

      return {
        eventId: event.id!,
        meetUrl,
      };
    }
  } catch (err: any) {
    console.warn(`Failed to check existing event by sessionId ${sessionId}:`, err.message || err);
  }

  return null;
}

/**
 * Deletes a Google Calendar event.
 */
export async function deleteCalendarEvent(eventId: string) {
  const connection = await getConnectedClient();
  if (!connection) return;

  const calendar = google.calendar({ version: "v3", auth: connection.client });
  try {
    await calendar.events.delete({
      calendarId: "primary",
      eventId,
    });
  } catch (err: any) {
    if (err.code === 404 || err.code === 410) return; // already gone
    console.error(`Failed to delete Google Calendar event ${eventId}:`, err.message || err);
    throw err; // Propagate for correct compensation logic
  }
}

/**
 * Disconnects the Google Calendar integration.
 * Performs Google OAuth token revocation before deleting local credentials.
 * Handles failures gracefully without exposing credentials.
 */
export async function disconnectGoogle() {
  const expectedEmail = calendarAccount();
  const [creds] = await db
    .select()
    .from(googleCredentials)
    .where(eq(googleCredentials.accountEmail, expectedEmail.toLowerCase()))
    .limit(1);

  if (!creds) {
    return;
  }

  const oauth2Client = getOAuth2Client();
  try {
    if (creds.refreshToken) {
      await oauth2Client.revokeToken(creds.refreshToken);
    }
  } catch (err: any) {
    console.warn("Google token revocation failed or token was already invalid:", err.message || err);
  } finally {
    // Always clean up the database representation
    await db
      .delete(googleCredentials)
      .where(eq(googleCredentials.accountEmail, expectedEmail.toLowerCase()));
  }
}

