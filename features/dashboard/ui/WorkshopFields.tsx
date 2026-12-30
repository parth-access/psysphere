import { FormField, fieldClass } from "@/features/shared/ui/FormField";
import { istDateInput, istTimeInput } from "@/lib/ids";

type Workshop = { title: string; description: string | null; classLevel: string | null; startsAt: Date; endsAt: Date; capacity: number | null };

/** The inputs for making or changing a workshop. */
export function WorkshopFields({ w }: { w?: Workshop }) {
  return (
    <>
      <FormField label="Title"><input name="title" required maxLength={120} defaultValue={w?.title} placeholder="e.g. Why do we forget? Memory, simply explained" className={fieldClass} /></FormField>
      <FormField label="What students will learn"><textarea name="description" rows={3} maxLength={2000} defaultValue={w?.description ?? ""} className={fieldClass} /></FormField>
      <FormField label="For">
        <select name="classLevel" defaultValue={w?.classLevel ?? "both"} className={fieldClass}>
          <option value="both">Class 11 & 12</option>
          <option value="class_11">Class 11</option>
          <option value="class_12">Class 12</option>
        </select>
      </FormField>
      <div className="grid grid-cols-2 gap-3">
        <FormField label="Date"><input type="date" name="date" required defaultValue={w && istDateInput(w.startsAt)} className={fieldClass} /></FormField>
        <FormField label="Time (IST)"><input type="time" name="time" required defaultValue={w && istTimeInput(w.startsAt)} className={fieldClass} /></FormField>
        <FormField label="Minutes"><input type="number" name="durationMin" required defaultValue={w ? Math.round((w.endsAt.getTime() - w.startsAt.getTime()) / 60_000) : 60} min={15} max={240} className={fieldClass} /></FormField>
        <FormField label="Seats"><input type="number" name="capacity" min={1} defaultValue={w?.capacity ?? ""} placeholder="No limit" className={fieldClass} /></FormField>
      </div>
    </>
  );
}
