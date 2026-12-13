/**
 * Files an assistant turn created, shown as cards under its final answer: the
 * runtime's `turnPresentation.deliverableFiles`, placed on this machine. A chat
 * file counts once the session listing reports it (it exists and has a disk
 * path); a working-folder write is taken as the runtime attested it.
 */

import type { ArtifactKind } from "../domain/artifact-kind.js";
import type { TurnDeliverableFileView } from "../domain/presentation-turn.js";
import {
  chatFileRef,
  isAbsoluteLocalPath,
  isChatFileRef,
  type ArtifactEntry,
  type ChatFileRoots
} from "./artifact-catalog.js";

export interface TurnCreatedFile {
  /** Catalog key: a chat ref (`artifacts/…`, `skill_output/…`, `library/…`) or an absolute path. */
  path: string;
  displayName: string;
  kind: ArtifactKind;
  /** Where the OS opens / saves it from. */
  diskPath: string;
  /** Written into a folder the user keeps (not the chat's own files): reveal instead of download. */
  inUserFolder: boolean;
  /** The runtime lists this chat page as openable in Design; never derived from the path. */
  canOpenInDesign?: true;
}

/**
 * Cards for one assistant row: its own list, which only the turn's last answer
 * carries.
 */
export function turnCreatedFiles(
  deliverables: ReadonlyArray<TurnDeliverableFileView> | undefined,
  artifacts: ReadonlyArray<ArtifactEntry>,
  roots: ChatFileRoots | null
): TurnCreatedFile[] {
  if (!deliverables?.length) return [];
  const catalog = new Map(artifacts.map((entry) => [entry.path, entry]));
  const found = new Map<string, TurnCreatedFile>();
  for (const file of deliverables) {
    const path = chatFileRef(file.path, roots);
    if (isChatFileRef(path)) {
      const listed = catalog.get(path);
      const diskPath = listed?.absolutePath;
      if (!diskPath) continue;
      found.set(path, {
        path,
        displayName: file.displayName,
        kind: file.kind,
        diskPath,
        inUserFolder: false,
        ...(listed.canOpenInDesign ? { canOpenInDesign: true as const } : {})
      });
    } else if (isAbsoluteLocalPath(path)) {
      found.set(path, {
        path,
        displayName: file.displayName,
        kind: file.kind,
        diskPath: path,
        inUserFolder: true
      });
    }
  }
  return [...found.values()].sort((a, b) =>
    a.displayName.localeCompare(b.displayName, undefined, { sensitivity: "base" })
  );
}
