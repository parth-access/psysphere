"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/server/authorization/requireRole";
import { approveJoinRequest, declineJoinRequest, enrollPaidRequest, JoinError, reopenJoinRequest } from "@/src/domains/joining/service";

const idSchema = z.guid();

function done(tab: string, notice: string, problem = false): never {
  revalidatePath("/dashboard/join-requests");
  revalidatePath("/join");
  redirect(`/dashboard/join-requests?tab=${tab}&notice=${encodeURIComponent(notice)}${problem ? "&problem=1" : ""}`);
}

export async function approveAction(formData: FormData) {
  const admin = await requireRole(["admin"]);
  const id = idSchema.parse(formData.get("id"));
  let notice: string;
  let problem = false;
  try {
    const r = await approveJoinRequest(id, admin.id);
    problem = !r.emailSent;
    notice = r.emailSent ? "Approved. Payment link emailed." : "Approved, but the email failed. Check email settings.";
  } catch (err) {
    notice = err instanceof JoinError ? err.message : "Couldn't approve this request.";
    problem = true;
  }
  done(String(formData.get("tab") || "pending"), notice, problem);
}

export async function declineAction(formData: FormData) {
  await requireRole(["admin"]);
  const id = idSchema.parse(formData.get("id"));
  const reason = String(formData.get("reason") || "").trim().slice(0, 500) || null;
  let notice = "Declined and student informed.";
  let problem = false;
  try {
    await declineJoinRequest(id, reason);
  } catch (err) {
    notice = err instanceof JoinError ? err.message : "Couldn't decline this request.";
    problem = true;
  }
  done(String(formData.get("tab") || "pending"), notice, problem);
}

export async function reopenAction(formData: FormData) {
  await requireRole(["admin"]);
  const id = idSchema.parse(formData.get("id"));
  try {
    await reopenJoinRequest(id);
  } catch (err) {
    done("declined", err instanceof JoinError ? err.message : "Couldn't reopen this request.", true);
  }
  done("pending", "Reopened. Approve it to email a new payment link.");
}

export async function retryEnrollAction(formData: FormData) {
  await requireRole(["admin"]);
  const id = idSchema.parse(formData.get("id"));
  const r = await enrollPaidRequest(id);
  if (!r.enrolled) done("paid", "It failed again. The reason is on the request below.", true);
  done("enrolled", "All set. The student is in the batch.");
}
