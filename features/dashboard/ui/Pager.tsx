import Link from "next/link";

export const PAGE_SIZE = 50;

/** Page number from the address (?page=2). Anything that isn't a sensible number is page 1. */
export function pageFrom(value: string | string[] | undefined) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n < 100_000 ? n : 1;
}

/** Previous / Next under a long list. Shows nothing when it all fits on one page. */
export function Pager({ path, page, total, keep = {} }: { path: string; page: number; total: number; keep?: Record<string, string> }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (pages === 1) return null;
  /** The other page, with the same search and filters. */
  const to = (n: number) => `${path}?${new URLSearchParams({ ...Object.fromEntries(Object.entries(keep).filter(([, v]) => v)), page: String(n) })}`;
  const link = "inline-flex min-h-11 items-center rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink-900 hover:bg-paper";
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-ink-500">Page {page} of {pages}</p>
      <div className="flex gap-2">
        {page > 1 && <Link href={to(page - 1)} className={link}>Previous</Link>}
        {page < pages && <Link href={to(page + 1)} className={link}>Next</Link>}
      </div>
    </nav>
  );
}
