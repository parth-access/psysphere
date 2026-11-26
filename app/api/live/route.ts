import { NextResponse } from "next/server";
import { getSessionUser } from "@/server/authorization/getProfile";
import { liveSignature } from "@/src/domains/live/signature";

export const dynamic = "force-dynamic";

/** The viewer's class fingerprint. Dashboards ask every few seconds and reload only when it changes. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ v: await liveSignature(user.id) }, { headers: { "cache-control": "no-store" } });
}
