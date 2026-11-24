"use client";

import { useActionState, useState } from "react";
import { FolderPlus, Loader2, Pencil, Trash2 } from "lucide-react";
import { createFolderAction, deleteFolderAction, renameFolderAction, type FolderFormState } from "@/app/dashboard/materials/folderActions";
import { PendingButton } from "@/features/shared/ui/PendingButton";
import { MAX_FOLDER_NAME } from "@/src/domains/materials/folderRules";

const input = "w-full min-h-11 px-4 border border-line rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-ink-700/25 focus:border-ink-700";
const label = "text-xs font-semibold text-ink-500 uppercase tracking-wider block mb-1";
const primary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-forest-800 px-5 text-sm font-semibold text-paper hover:bg-forest-900 disabled:opacity-60";
const quiet = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-line bg-white px-5 text-sm font-semibold text-ink-900 hover:bg-paper disabled:opacity-60";

/**
 * Opens a small panel and closes it once the action reports success. Comparing the success time with when the panel
 * was opened avoids resetting state in an effect.
 */
function usePanel(state: FolderFormState) {
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  const open = openedAt !== null && !(state.done && state.done > openedAt);
  return { open, show: () => setOpenedAt(Date.now()), hide: () => setOpenedAt(null) };
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="absolute left-0 top-full z-30 mt-2 w-[min(20rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-4 text-left shadow-[0_12px_32px_-16px_rgba(21,40,29,0.35)] sm:left-auto sm:right-0">
      <p className="mb-3 font-semibold text-ink-900">{title}</p>
      {children}
    </div>
  );
}

function Problem({ text }: { text?: string }) {
  return text ? <p role="alert" className="rounded-xl bg-rose-100 px-3 py-2 text-sm font-medium text-rose-600">{text}</p> : null;
}

/** "New folder" for the top level (pick a batch) or inside a folder (it takes the folder's batch). */
export function NewFolderButton({ parentId, batches, label: buttonLabel = "New folder" }: { parentId?: string; batches?: { id: string; name: string }[]; label?: string }) {
  const [state, action, pending] = useActionState(createFolderAction, {});
  const panel = usePanel(state);
  const noBatches = !parentId && !batches?.length;

  return (
    <div className="relative">
      <button type="button" onClick={panel.open ? panel.hide : panel.show} disabled={noBatches} aria-expanded={panel.open} className={primary}>
        <FolderPlus className="h-4 w-4" aria-hidden="true" /> {buttonLabel}
      </button>
      {panel.open && (
        <Panel title={parentId ? "New subfolder" : "New folder"}>
          <form action={action} className="space-y-3">
            {parentId && <input type="hidden" name="parentId" value={parentId} />}
            <div>
              <label htmlFor="new-folder-name" className={label}>Name</label>
              <input id="new-folder-name" name="name" required autoFocus maxLength={MAX_FOLDER_NAME} defaultValue={state.name} placeholder="e.g. Chapter 3 notes" className={input} />
            </div>
            {!parentId && (
              <div>
                <label htmlFor="new-folder-batch" className={label}>Which batch can see it</label>
                <select id="new-folder-batch" name="batchId" required className={input}>
                  {batches!.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
                <p className="mt-1 text-[13px] text-ink-500">Only this batch sees the folder and everything in it.</p>
              </div>
            )}
            <Problem text={state.error} />
            <div className="flex gap-2">
              <button type="submit" disabled={pending} className={`${primary} flex-1`}>
                {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Create
              </button>
              <button type="button" onClick={panel.hide} className={quiet}>Cancel</button>
            </div>
          </form>
        </Panel>
      )}
    </div>
  );
}

/** Rename and delete for the folder being viewed. Deleting asks once more and says how much goes with it. */
export function FolderMenu({ folder, contents }: { folder: { id: string; name: string }; contents: string }) {
  const [state, action, pending] = useActionState(renameFolderAction, {});
  const panel = usePanel(state);
  const [confirming, setConfirming] = useState(false);

  return (
    <div className="relative">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => { setConfirming(false); if (panel.open) panel.hide(); else panel.show(); }} aria-expanded={panel.open} className={quiet}>
          <Pencil className="h-4 w-4" aria-hidden="true" /> Rename
        </button>
        <button type="button" onClick={() => { panel.hide(); setConfirming((c) => !c); }} aria-expanded={confirming} className={`${quiet} text-rose-600 hover:bg-rose-100`}>
          <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete
        </button>
      </div>
      {panel.open && (
        <Panel title="Rename folder">
          <form action={action} className="space-y-3">
            <input type="hidden" name="folderId" value={folder.id} />
            <input aria-label="Folder name" name="name" required autoFocus maxLength={MAX_FOLDER_NAME} defaultValue={state.name ?? folder.name} className={input} />
            <Problem text={state.error} />
            <div className="flex gap-2">
              <button type="submit" disabled={pending} className={`${primary} flex-1`}>
                {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save
              </button>
              <button type="button" onClick={panel.hide} className={quiet}>Cancel</button>
            </div>
          </form>
        </Panel>
      )}
      {confirming && (
        <Panel title={`Delete “${folder.name}”?`}>
          <p className="mb-3 text-sm text-ink-700">
            {contents === "Empty" ? "The folder is empty." : `This also deletes everything inside: ${contents}.`} Students lose access straight away, and it can’t be undone.
          </p>
          <form action={deleteFolderAction} className="flex gap-2">
            <input type="hidden" name="folderId" value={folder.id} />
            <PendingButton className="min-h-11 flex-1 rounded-full bg-rose-600 px-5 text-sm font-semibold text-white hover:opacity-90">Delete folder</PendingButton>
            <button type="button" onClick={() => setConfirming(false)} className={quiet}>Keep it</button>
          </form>
        </Panel>
      )}
    </div>
  );
}
