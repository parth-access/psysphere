"use client";

import { useState } from "react";
import { FormField, fieldClass } from "@/features/shared/ui/FormField";
import { PAYMENT_METHODS, type ClassLevel, allPlans } from "@/src/domains/joining/plans";

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** What a student paid directly. Picking a plan fills in its fee, which can be changed for a discount. */
export function PaymentFields({ classLevel, today, defaultPlanId = "" }: { classLevel: ClassLevel; today: string; defaultPlanId?: string }) {
  const plans = allPlans(classLevel);
  const fee = (id: string) => String(plans.find((p) => p.id === id)?.amountInr ?? "");
  const [planId, setPlanId] = useState(fee(defaultPlanId) ? defaultPlanId : "");
  const [amount, setAmount] = useState(fee(defaultPlanId));
  return (
    <>
      <FormField label="Plan">
        <select name="planId" required value={planId} onChange={(e) => { setPlanId(e.target.value); setAmount(fee(e.target.value)); }} className={fieldClass}>
          <option value="" disabled>Choose a plan</option>
          {plans.map((p) => <option key={p.id} value={p.id}>{p.name} · {inr(p.amountInr)}</option>)}
        </select>
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Amount received (₹)">
          <input name="amountInr" type="number" min={0} step={1} required value={amount} onChange={(e) => setAmount(e.target.value)} className={fieldClass} />
        </FormField>
        <FormField label="Paid on">
          <input name="paidOn" type="date" required max={today} defaultValue={today} className={fieldClass} />
        </FormField>
        <FormField label="Paid by">
          <select name="method" required className={fieldClass}>
            {Object.entries(PAYMENT_METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </FormField>
        <FormField label="Payment reference (optional)">
          <input name="reference" maxLength={100} placeholder="UTR or payment ID" className={fieldClass} />
        </FormField>
      </div>
    </>
  );
}
