import Link from "next/link";
import { Search } from "lucide-react";
import type { ReactNode } from "react";
import { fieldClass } from "@/features/shared/ui/FormField";

/** Search box above a list. It goes in the address, so results can be bookmarked and the back button works. */
export function SearchForm({ path, q, label, filtered, children }: { path: string; q: string; label: string; filtered?: boolean; children?: ReactNode }) {
  return (
    <form action={path} role="search" className="flex flex-wrap items-center gap-2">
      <input type="search" name="q" defaultValue={q} aria-label={label} placeholder={label} className={`${fieldClass} min-w-0 flex-1 basis-56`} />
      {children}
      <button type="submit" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-forest-800 px-4 text-sm font-semibold text-paper hover:bg-forest-900">
        <Search className="h-4 w-4" aria-hidden="true" /> Search
      </button>
      {(q || filtered) && <Link href={path} className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-ink-900 underline">Clear</Link>}
    </form>
  );
}
