"use client";

import { useState } from "react";
import { addStudentAction } from "@/app/dashboard/students/actions";
import { ActionForm } from "@/features/shared/ui/ActionForm";
import { FormField, fieldClass } from "@/features/shared/ui/FormField";
import type { ClassLevel } from "@/src/domains/joining/plans";
import { PaymentFields } from "./PaymentFields";

type Batch = { id: string; name: string; classLevel: ClassLevel };
export type AddStudentStart = {
  requestId: string; studentName: string; email: string; phone: string; parentName: string; parentPhone: string; parentEmail: string | null; batchId: string; planId: string;
};

export function AddStudentForm({ batches, today, start }: { batches: Batch[]; today: string; start?: AddStudentStart }) {
  const [batchId, setBatchId] = useState(batches.some((b) => b.id === start?.batchId) ? start!.batchId : "");
  const batch = batches.find((b) => b.id === batchId);
  return (
    <ActionForm action={addStudentAction} submit="Add student" className="space-y-5">
      {start && <input type="hidden" name="requestId" value={start.requestId} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Student's full name"><input name="studentName" required maxLength={100} defaultValue={start?.studentName} className={fieldClass} /></FormField>
        <FormField label="Student's email" hint="They log in with this."><input name="email" type="email" required defaultValue={start?.email} className={fieldClass} /></FormField>
        <FormField label="Student's phone"><input name="phone" type="tel" required defaultValue={start?.phone} className={fieldClass} /></FormField>
        <FormField label="Parent's full name"><input name="parentName" required maxLength={100} defaultValue={start?.parentName} className={fieldClass} /></FormField>
        <FormField label="Parent's phone"><input name="parentPhone" type="tel" required defaultValue={start?.parentPhone} className={fieldClass} /></FormField>
        <FormField label="Parent's email (optional)" hint="Weekly reports go here."><input name="parentEmail" type="email" defaultValue={start?.parentEmail ?? ""} className={fieldClass} /></FormField>
      </div>
      <FormField label="Batch">
        <select name="batchId" required value={batchId} onChange={(e) => setBatchId(e.target.value)} className={fieldClass}>
          <option value="" disabled>Choose a batch</option>
          {batches.map((b) => <option key={b.id} value={b.id}>{b.name} · {b.classLevel === "class_11" ? "Class 11" : "Class 12"}</option>)}
        </select>
      </FormField>
      {batch ? (
        <PaymentFields key={batch.classLevel} classLevel={batch.classLevel} today={today} defaultPlanId={start?.planId} />
      ) : (
        <p className="text-sm text-ink-500">Choose a batch to see its plans.</p>
      )}
    </ActionForm>
  );
}
