/**
 * Where a project file came from (`origin` of `listProjectArtifacts` / `listChatFiles`, owned by the
 * runtime's `chat/library-origin.ts`). The client only words it: a file whose origin nothing records
 * shows no "From".
 */

import { isRecord } from "../../domain/is-record.js";
import { uiText } from "../../i18n/ui-text.js";

export type LibraryOrigin =
  | { kind: "chat"; sessionId: string }
  | { kind: "design"; designProjectId: string; designName: string; folderName?: string }
  | { kind: "automation"; name: string }
  | { kind: "user" };

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined;

/** An entry's `origin`; undefined when absent or of a kind this client does not know. */
export function readLibraryOrigin(value: unknown): LibraryOrigin | undefined {
  if (!isRecord(value)) return undefined;
  if (value.kind === "user") return { kind: "user" };
  if (value.kind === "chat") {
    const sessionId = text(value.sessionId);
    return sessionId ? { kind: "chat", sessionId } : undefined;
  }
  if (value.kind === "automation") {
    const name = text(value.name);
    return name ? { kind: "automation", name } : undefined;
  }
  if (value.kind === "design") {
    const designProjectId = text(value.designProjectId);
    const designName = text(value.designName);
    const folderName = text(value.folderName);
    return designProjectId && designName
      ? { kind: "design", designProjectId, designName, ...(folderName ? { folderName } : {}) }
      : undefined;
  }
  return undefined;
}

/** `chatTitle` names a chat origin ("From “<chat>”"); without it a chat origin has no wording. */
export function libraryOriginText(
  origin: LibraryOrigin | undefined,
  chatTitle: string | null
): string | null {
  switch (origin?.kind) {
    case "chat":
      return chatTitle === null ? null : uiText("library.origin.chat", { name: chatTitle });
    case "design":
      return uiText("library.origin.design", { name: origin.designName });
    case "automation":
      return uiText("library.origin.automation", { name: origin.name });
    case "user":
      return uiText("library.origin.user");
    default:
      return null;
  }
}
