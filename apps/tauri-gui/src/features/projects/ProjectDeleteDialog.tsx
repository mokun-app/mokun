/** The confirm of "Delete Project": names the project, one destructive button, a busy guard (Swift "Delete Everything"). */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { AlertDialog, destructiveAction } from "../../ui/primitives/AlertDialog.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";

export function ProjectDeleteDialog({
  mode,
  name,
  busy,
  onCancel,
  onConfirm
}: {
  mode: ThemeMode;
  name: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}): JSX.Element {
  return (
    <AlertDialog
      mode={mode}
      title={uiText("projects.page.deleteTitle", { name })}
      message={uiText("projects.page.deleteMessage")}
      dismissible={!busy}
      onDismiss={onCancel}
      actions={[
        { label: uiText("projects.cancel"), role: "cancel", disabled: busy, onSelect: onCancel },
        destructiveAction(
          "project.delete",
          busy ? uiText("projects.page.deleting") : uiText("projects.page.deleteEverything"),
          onConfirm,
          busy
        )
      ]}
    />
  );
}
