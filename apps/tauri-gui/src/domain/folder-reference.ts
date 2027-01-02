/**
 * A Folder-tab row dragged into the composer becomes an `@` file reference,
 * not an attachment: the composer inserts the row's folder-relative path at
 * the caret. Relative paths resolve into the chat's working folder in the runtime.
 */

import { fileReferenceToken } from "./file-mention.js";

/**
 * Replaces the selection with the reference and a trailing space. An `@` only
 * starts a reference after whitespace, so a space goes in front when the
 * text before the selection does not end in one.
 */
export function insertFileReference(
  text: string,
  selection: { start: number; end: number },
  path: string
): { text: string; caret: number } {
  const start = Math.max(0, Math.min(selection.start, text.length));
  const end = Math.max(start, Math.min(selection.end, text.length));
  const before = text.slice(0, start);
  const lead = before === "" || /\s$/.test(before) ? "" : " ";
  const inserted = `${lead}${fileReferenceToken(path)} `;
  return { text: before + inserted + text.slice(end), caret: before.length + inserted.length };
}
