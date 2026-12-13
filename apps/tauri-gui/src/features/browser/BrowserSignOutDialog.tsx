/** Confirmation before the pane clears every remembered sign-in. */

import type { JSX } from "react";
import { AlertDialog } from "../../ui/primitives/AlertDialog.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export function BrowserSignOutDialog({
  mode,
  onDismiss,
  onConfirm
}: {
  mode: ThemeMode;
  onDismiss: () => void;
  onConfirm: () => void;
}): JSX.Element {
  return (
    <AlertDialog
      mode={mode}
      title={uiText("browser.pane.signOutTitle")}
      message={uiText("browser.pane.signOutMessage")}
      onDismiss={onDismiss}
      actions={[
        { label: uiText("browser.pane.cancel"), role: "cancel", onSelect: onDismiss },
        {
          label: uiText("browser.pane.signOut"),
          role: "destructive",
          actionId: "browser.signOut",
          onSelect: onConfirm
        }
      ]}
    />
  );
}
