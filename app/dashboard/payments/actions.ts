"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/server/authorization/requireRole";
import { fields, formResult, type FormState } from "@/server/formResult";
import { recordRefund } from "@/src/domains/joining/payments";

const refundSchema = z.object({
  paymentId: z.guid(),
  refundedInr: z.string().min(1, "Enter the amount refunded").transform(Number).pipe(z.number("Enter the amount as a number").int("Enter whole rupees").min(0, "The amount can't be below zero")),
  note: z.string().max(500, "Keep the note under 500 letters").transform((v) => v || null),
});

export async function recordRefundAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return formResult(async () => {
    await requireRole(["admin"]);
    const v = refundSchema.parse(fields(fd));
    await recordRefund(v.paymentId, v.refundedInr, v.note);
    revalidatePath("/dashboard", "layout");
    return v.refundedInr ? "Refund saved." : "Refund cleared.";
  });
}
