/** How deep folders can go: a top folder plus four levels of subfolders. */
export const MAX_FOLDER_DEPTH = 5;
export const MAX_FOLDER_NAME = 60;

/**
 * Checks a new or renamed folder's name against the folders beside it.
 * Returns a message to show, or null when the name is fine. `name` arrives trimmed.
 */
export function folderNameProblem(name: string, siblingNames: string[]): string | null {
  // A slash would read like a step in the folder path.
  if (/[/\\]/.test(name)) return "Folder names can’t contain / or \\.";
  // "Notes" and "notes " look the same to students, so they count as the same name.
  const key = name.toLocaleLowerCase("en-IN");
  if (siblingNames.some((s) => s.trim().toLocaleLowerCase("en-IN") === key)) return `There’s already a folder called “${name}” here.`;
  return null;
}
