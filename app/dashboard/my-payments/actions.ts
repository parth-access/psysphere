"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/server/authorization/requireRole";
import { formResult, type FormState } from "@/server/formResult";
import { startRenewal } from "@/src/domains/joining/renewals";

export async function renewAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    const me = await requireRole(["student"]);
    const token = await startRenewal(me.id, z.guid().parse(fd.get("enrollmentId")), String(fd.get("planId")));
    redirect(`/join/pay/${token}`);
  });
}
