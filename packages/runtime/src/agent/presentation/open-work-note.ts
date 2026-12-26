import type { OpenWorkNote } from "../../contracts/notice-types.js";

export const OPEN_WORK_NOTE_HEADING = "**Still open after this answer:**";

/** Status of a check that did not run: nothing failed, nothing was shown to pass. */
export const UNVERIFIED_STATUS = "unverified";

/** The check id an unverified item names — its content up to the first `: ` — or undefined for any other item. */
export function unverifiedCheckOf(item: { status: string; content: string }): string | undefined {
  if (item.status !== UNVERIFIED_STATUS) return undefined;
  const at = item.content.indexOf(": ");
  const check = (at < 0 ? item.content : item.content.slice(0, at)).trim();
  return check || undefined;
}

/** A todo status as words (`in_progress` → `in progress`); the enum name is never shown. */
function openWorkStatusWords(status: string): string {
  return status.replaceAll("_", " ");
}

/** The note as it was stored before statuses were spelled as words — old answers still localize. */
export function renderLegacyOpenWorkNote(note: OpenWorkNote): string {
  return [
    OPEN_WORK_NOTE_HEADING,
    ...note.items.map((todo) => `- [${todo.status}] ${todo.content}`),
    note.more > 0 ? `- …and ${note.more} more` : ""
  ]
    .filter(Boolean)
    .join("\n");
}

/** The base-language note (model history and stored answer). */
export function renderOpenWorkNote(note: OpenWorkNote): string {
  return [
    OPEN_WORK_NOTE_HEADING,
    ...note.items.map((todo) => `- [${openWorkStatusWords(todo.status)}] ${todo.content}`),
    note.more > 0 ? `- …and ${note.more} more` : ""
  ]
    .filter(Boolean)
    .join("\n");
}
