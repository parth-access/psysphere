"use client";

import { startTransition, useActionState, useEffect, useRef, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { FormState } from "@/server/formResult";

const BUTTON = {
  primary: "bg-forest-800 text-paper hover:bg-forest-900",
  plain: "border border-line bg-white text-ink-900 hover:bg-paper",
  danger: "border border-line bg-white text-rose-600 hover:bg-rose-100",
};

/**
 * A form that shows what its action says went right or wrong, and keeps what was typed when it went wrong.
 * `confirm` asks first. `clear` empties the form after it works, for forms that add things.
 */
export function ActionForm({
  action,
  submit,
  tone = "primary",
  confirm: question,
  clear,
  className,
  buttonClassName,
  children,
}: {
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  submit: ReactNode;
  tone?: keyof typeof BUTTON;
  confirm?: string;
  clear?: boolean;
  className?: string;
  buttonClassName?: string;
  children?: ReactNode;
}) {
  const [state, run, pending] = useActionState<FormState, FormData>(action, {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (clear && state.ok) form.current?.reset();
  }, [clear, state]);

  return (
    <form
      ref={form}
      className={cn("space-y-4", className)}
      onSubmit={(e) => {
        // Not <form action>: React empties those after every submit, which would lose the typing on an error.
        e.preventDefault();
        if (pending || (question && !window.confirm(question))) return;
        const data = new FormData(e.currentTarget);
        startTransition(() => run(data));
      }}
    >
      {children}
      <button
        type="submit"
        disabled={pending}
        className={cn("inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-60", BUTTON[tone], buttonClassName)}
      >
        {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {submit}
      </button>
      {!pending && state.ok && <p role="status" className="text-sm font-medium text-sage-600">{state.ok}</p>}
      {!pending && state.error && <p role="alert" className="rounded-xl bg-rose-100 px-4 py-3 text-sm font-medium text-rose-600">{state.error}</p>}
    </form>
  );
}
