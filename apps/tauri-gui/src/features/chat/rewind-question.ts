/** What the restore question says: what goes back, which files, and whether it can be undone. */

import { uiText } from "../../i18n/ui-text.js";
import type { ConfirmRequest } from "../../ui/primitives/AlertDialog.js";

/** The runtime's `previewRewind`. */
export interface RewindPreview {
  files: string[];
  /** Those of `files` a commit changed since. */
  committed: string[];
  undoable: boolean;
}

/**
 * Names a dialog lists before it counts the rest.
 * @provenance design
 */
const LISTED_FILES = 6;

export function filesMessage(intro: string, files: readonly string[]): string {
  const rest = files.length - LISTED_FILES;
  return [
    intro,
    "",
    ...files.slice(0, LISTED_FILES),
    ...(rest > 0 ? [uiText("chat.actions.changedFilesMore", { count: rest })] : [])
  ].join("\n");
}

/** Asks for the preview, then puts the question. */
export async function askToRewind(
  runId: string,
  previewRewind: ((runId: string) => Promise<RewindPreview | null>) | undefined,
  ask: (request: ConfirmRequest) => void,
  onConfirm: () => void
): Promise<void> {
  ask(rewindRequest((await previewRewind?.(runId)) ?? null, onConfirm));
}

/** Without a preview the question says only what a restore does. */
function rewindRequest(preview: RewindPreview | null, onConfirm: () => void): ConfirmRequest {
  const effect = uiText("chat.actions.rewindConfirmMessage");
  const committed = new Set(preview?.committed);
  const uncommitted = preview?.files.filter((file) => !committed.has(file)) ?? [];
  const details = preview
    ? [
        ...(preview.files.length === 0 ? [uiText("chat.actions.rewindNoFiles")] : []),
        ...(uncommitted.length > 0
          ? [filesMessage(uiText("chat.actions.rewindFiles"), uncommitted)]
          : []),
        ...(committed.size > 0
          ? [filesMessage(uiText("chat.actions.rewindCommitted"), [...committed])]
          : []),
        uiText(preview.undoable ? "chat.actions.rewindUndoable" : "chat.actions.rewindFinal")
      ]
    : [];
  return {
    actionId: "message.restore",
    title: uiText("chat.actions.rewindConfirmTitle"),
    message: [effect, ...details].join("\n\n"),
    confirmLabel: uiText("chat.actions.rewindConfirmButton"),
    onConfirm
  };
}
