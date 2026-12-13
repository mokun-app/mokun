/** Delete confirmation of the explorer (always asked first; the result is undoable). */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { AlertDialog } from "../../ui/primitives/AlertDialog.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import type { TreeEntry } from "./explorer-tree.js";

export function ExplorerDeleteDialog({
  mode,
  target,
  onCancel,
  onConfirm
}: {
  mode: ThemeMode;
  target: TreeEntry;
  onCancel: () => void;
  onConfirm: () => void;
}): JSX.Element {
  return (
    <AlertDialog
      mode={mode}
      title={uiText("inspector.explorer.deleteTitle", { name: target.name })}
      message={
        target.isDirectory
          ? uiText("inspector.explorer.deleteFolderMessage")
          : uiText("inspector.explorer.deleteFileMessage")
      }
      actions={[
        { label: uiText("inspector.dialog.cancel"), role: "cancel", onSelect: onCancel },
        {
          label: uiText("inspector.explorer.delete"),
          role: "destructive",
          actionId: "explorer.delete",
          onSelect: onConfirm
        }
      ]}
      onDismiss={onCancel}
    />
  );
}
