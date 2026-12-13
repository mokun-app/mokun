/** The pane's two dialogs: importing sign-ins from the user's browsers and signing out everywhere. */

import type { JSX } from "react";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import type { BrowserPanePort } from "./browser-pane-port.js";
import { BrowserCookieImportDialog } from "./BrowserCookieImportDialog.js";
import { BrowserSignOutDialog } from "./BrowserSignOutDialog.js";

export interface BrowserPaneDialogsProps {
  mode: ThemeMode;
  port: BrowserPanePort;
  importOpen: boolean;
  signOutOpen: boolean;
  /** A page is open (it reloads to pick up changed sign-ins). */
  hasPage: boolean;
  onImportClosed: () => void;
  onSignOutDismissed: () => void;
  reload: () => void;
  onError: (reason: string | null) => void;
}

export function BrowserPaneDialogs({
  mode,
  port,
  importOpen,
  signOutOpen,
  hasPage,
  onImportClosed,
  onSignOutDismissed,
  reload,
  onError
}: BrowserPaneDialogsProps): JSX.Element {
  return (
    <>
      {importOpen ? (
        <BrowserCookieImportDialog
          mode={mode}
          port={port}
          onClose={(imported) => {
            onImportClosed();
            // The open page picks up the new sign-ins.
            if (imported && hasPage) reload();
          }}
        />
      ) : null}
      {signOutOpen ? (
        <BrowserSignOutDialog
          mode={mode}
          onDismiss={onSignOutDismissed}
          onConfirm={() => {
            onSignOutDismissed();
            void port.cookies({ action: "clear" }).then((answer) => {
              if (!answer.ok) onError(answer.reason);
              else if (hasPage) reload();
            });
          }}
        />
      ) : null}
    </>
  );
}
