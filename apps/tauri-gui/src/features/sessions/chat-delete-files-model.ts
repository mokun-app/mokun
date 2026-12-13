/**
 * The files a chat owns when it is about to be deleted (Swift `ChatDeleteFilesModel`): the ones kept in
 * the project stay, the others go with the chat unless the person keeps them first.
 */

import { isRecord } from "../../domain/is-record.js";

/** One file of the chat as the person knows it (a folder of an artifact is one file). */
export interface ChatDeleteFile {
  /** `artifacts/<name>`, `library/<name>`, … — the unit the runtime moves or deletes as one. */
  id: string;
  name: string;
  /** A file of the unit: what Keep sends. */
  ref: string;
  /** The runtime moves this file into the project instead of deleting it. */
  kept: boolean;
  canKeep: boolean;
}

/** `artifacts/<name>/…` is one file named `<name>`; a loose page is itself. */
export function chatFileUnit(ref: string): string {
  const segments = ref.split("/");
  return segments.length >= 3 ? segments.slice(0, 2).join("/") : ref;
}

/**
 * The chat's files from a `listChatFiles` answer: its own `artifacts/`, `skill_output/` and
 * `uploads/`, and what it kept in the project. Other chats' kept files are not its. Null when the
 * runtime could not list them: the plain confirmation stays.
 */
export function chatDeleteFiles(result: unknown, sessionId: string): ChatDeleteFile[] | null {
  if (!isRecord(result) || result.success !== true || !Array.isArray(result.entries)) return null;
  const files = new Map<string, ChatDeleteFile>();
  for (const entry of result.entries) {
    if (!isRecord(entry) || typeof entry.path !== "string" || entry.path === "") continue;
    const kept = entry.area === "library";
    if (kept && entry.sourceSessionId !== sessionId) continue;
    const id = chatFileUnit(entry.path);
    if (files.has(id)) continue;
    files.set(id, {
      id,
      name: id.split("/").pop() ?? id,
      ref: entry.path,
      kept,
      canKeep:
        !kept && (entry.path.startsWith("artifacts/") || entry.path.startsWith("skill_output/"))
    });
  }
  return [...files.values()];
}
