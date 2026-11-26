"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import type { FormState } from "@/app/dashboard/tests/actions";

/**
 * A quiz button's form. The button stops spinning as soon as the server says the change is saved; the page is then
 * reloaded separately, so a slow reload can't leave the button stuck. Asks first when `confirmMessage` is given.
 * A refusal ("Add at least one question first") shows under the form; success shows on the reloaded page itself.
 */
export function QuizActionForm({
  action,
  confirmMessage,
  className,
  children,
}: {
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  confirmMessage?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [state, formAction] = useActionState(action, null);

  // After the reply has been shown, not inside it: the reload runs on its own and the button is already free.
  useEffect(() => {
    if (state?.ok) router.refresh();
  }, [state, router]);

  return (
    <form
      action={formAction}
      className={className}
      onSubmit={(e) => {
        if (confirmMessage && !confirm(confirmMessage)) e.preventDefault();
      }}
    >
      {children}
      {state?.error && (
        <p role="alert" className="basis-full text-sm font-medium text-rose-700">
          {state.error}
        </p>
      )}
    </form>
  );
}
