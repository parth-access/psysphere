import { cancelClassAction, updateClassAction } from "@/app/dashboard/classes/actions";
import { ActionForm } from "@/features/shared/ui/ActionForm";
import { FormField, fieldClass } from "@/features/shared/ui/FormField";
import { istDateInput, istTimeInput } from "@/lib/ids";

type Class = { id: string; title: string; topicTitle: string; startsAt: Date; endsAt: Date };

/** Change or cancel a class that isn't over yet. */
export function ClassControls({ cls }: { cls: Class }) {
  return (
    <details className="mt-4 rounded-xl border border-line bg-white p-4">
      <summary className="cursor-pointer text-sm font-semibold text-ink-900">Change or cancel</summary>
      <ActionForm action={updateClassAction} submit="Save changes" className="mt-4 space-y-4">
        <input type="hidden" name="sessionId" value={cls.id} />
        <FormField label="Title"><input name="title" required maxLength={100} defaultValue={cls.title} className={fieldClass} /></FormField>
        <FormField label="Topic"><input name="topicTitle" required maxLength={200} defaultValue={cls.topicTitle} className={fieldClass} /></FormField>
        <div className="grid gap-4 sm:grid-cols-3">
          <FormField label="Date"><input name="date" type="date" required defaultValue={istDateInput(cls.startsAt)} className={fieldClass} /></FormField>
          <FormField label="Starts at"><input name="time" type="time" required defaultValue={istTimeInput(cls.startsAt)} className={fieldClass} /></FormField>
          <FormField label="Minutes"><input name="duration" type="number" min={5} max={600} required defaultValue={Math.round((cls.endsAt.getTime() - cls.startsAt.getTime()) / 60_000)} className={fieldClass} /></FormField>
        </div>
        <p className="text-[13px] text-ink-500">If the time changes, every student in the batch gets an email. The Meet link stays the same.</p>
      </ActionForm>
      <CancelClass cls={cls} label="Cancel this class" message={`Cancel “${cls.title}”? Every student in the batch gets an email. This can’t be undone.`} />
    </details>
  );
}

export function CancelClass({ cls, label, message }: { cls: Pick<Class, "id">; label: string; message: string }) {
  return (
    <ActionForm action={cancelClassAction} submit={label} tone="danger" confirm={message} className="mt-4 space-y-2">
      <input type="hidden" name="sessionId" value={cls.id} />
    </ActionForm>
  );
}
