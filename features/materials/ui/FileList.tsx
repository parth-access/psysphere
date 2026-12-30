import { Download, FileText } from "lucide-react";
import { deleteMaterialAction } from "@/app/dashboard/materials/actions";
import { ConfirmForm } from "@/features/tests/ui/ConfirmForm";
import { PendingButton } from "@/features/shared/ui/PendingButton";
import { formatIST } from "@/lib/ids";

export type FileRow = { id: string; title: string; description: string | null; sizeBytes: number | null; createdAt: Date; place: string };

const size = (b: number | null) => (b == null ? "" : b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export function FileList({ files, canDelete }: { files: FileRow[]; canDelete: boolean }) {
  return (
    <ul className="divide-y divide-line">
      {files.map((m) => (
        <li key={m.id} className="flex flex-wrap items-center gap-4 py-4 first:pt-0 last:pb-0">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-ink-100 text-ink-900"><FileText className="h-5 w-5" aria-hidden="true" /></span>
          <div className="min-w-0 flex-1 basis-48">
            <p className="font-semibold text-ink-900">{m.title}</p>
            <p className="text-sm text-ink-500">{[m.place, size(m.sizeBytes), formatIST(m.createdAt, { dateStyle: "medium" })].filter(Boolean).join(" · ")}</p>
            {m.description && <p className="text-sm text-ink-500">{m.description}</p>}
          </div>
          <a href={`/api/materials/${m.id}`} className="inline-flex min-h-10 items-center gap-2 rounded-full bg-forest-800 px-4 text-sm font-semibold text-paper hover:bg-forest-900">
            <Download className="h-4 w-4" aria-hidden="true" /> Download
          </a>
          {canDelete && (
            <ConfirmForm action={deleteMaterialAction} message={`Delete “${m.title}”? Students won’t be able to open it any more.`}>
              <input type="hidden" name="id" value={m.id} />
              <PendingButton className="min-h-10 rounded-xl border border-line px-3 text-sm font-semibold text-rose-600 hover:bg-rose-100">Delete</PendingButton>
            </ConfirmForm>
          )}
        </li>
      ))}
    </ul>
  );
}
