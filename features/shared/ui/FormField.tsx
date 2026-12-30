import type { ReactNode } from "react";

export const fieldClass =
  "w-full min-h-11 px-4 py-2 border border-line rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary";

/** A label above its input. The label wraps the input, so neither needs an id. */
export function FormField({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold text-ink-900">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[13px] text-ink-500">{hint}</span>}
    </label>
  );
}
