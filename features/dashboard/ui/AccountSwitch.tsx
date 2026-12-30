import { ActionForm } from "@/features/shared/ui/ActionForm";
import { setAccountActiveAction } from "@/app/dashboard/students/actions";

/** Switches a student's or teacher's login on or off. */
export function AccountSwitch({ id, name, isActive, warning }: { id: string; name: string; isActive: boolean; warning?: string }) {
  return (
    <ActionForm
      action={setAccountActiveAction}
      submit={isActive ? "Switch off account" : "Switch on account"}
      tone={isActive ? "danger" : "primary"}
      confirm={isActive ? `Switch off ${name}'s account? They can't log in until you switch it on again. Nothing is deleted.${warning ? ` ${warning}` : ""}` : undefined}
      className="space-y-2"
    >
      <input type="hidden" name="profileId" value={id} />
      <input type="hidden" name="active" value={isActive ? "0" : "1"} />
    </ActionForm>
  );
}
