import Link from "next/link";
import { ChevronRight, Folder } from "lucide-react";
import type { FolderCard } from "@/src/domains/materials/folders";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

function contents(f: FolderCard) {
  if (!f.folders && !f.files) return "Empty";
  return [f.folders && plural(f.folders, "folder"), f.files && plural(f.files, "file")].filter(Boolean).join(" · ");
}

/** Folders as cards. The batch shows only on the top level, since everything inside a folder shares its batch. */
export function FolderGrid({ folders, showBatch }: { folders: FolderCard[]; showBatch?: boolean }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {folders.map((f) => (
        <li key={f.id}>
          <Link
            href={`/dashboard/materials/folders/${f.id}`}
            className="group flex min-h-[76px] items-center gap-3 rounded-2xl border border-line bg-surface p-4 transition-colors hover:border-forest-500 hover:bg-forest-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-700/40"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gold-100 text-gold-700">
              <Folder className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 font-semibold leading-snug text-ink-900">{f.name}</span>
              <span className="block truncate text-[13px] text-ink-500">{contents(f)}</span>
              {showBatch && <span className="mt-0.5 block truncate text-[12px] font-medium text-forest-700">{f.batchName}</span>}
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-ink-300 transition-transform group-hover:translate-x-0.5 group-hover:text-ink-500" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
