/**
 * The pane's Workflows overlays (menu + record dialog), rendered at the pane
 * root. The "…" menu's Workflows entry opens the menu under the "…" button.
 */

import type { JSX } from "react";
import { ContextMenu } from "../../ui/primitives/Menu.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { BrowserWorkflowRecordDialog } from "./BrowserWorkflowRecordDialog.js";
import type { BrowserWorkflowsState } from "./use-browser-workflows.js";

export function BrowserWorkflowsOverlays({
  mode,
  workflows
}: {
  mode: ThemeMode;
  workflows: BrowserWorkflowsState;
}): JSX.Element {
  return (
    <>
      {workflows.menuAt ? (
        <ContextMenu
          mode={mode}
          label={uiText("browser.pane.workflows")}
          x={workflows.menuAt.x}
          y={workflows.menuAt.y}
          entries={workflows.entries}
          anchorRef={workflows.anchorRef}
          onClose={workflows.closeMenu}
        />
      ) : null}
      {workflows.recordDialog ? (
        <BrowserWorkflowRecordDialog
          mode={mode}
          onStart={workflows.startRecording}
          onClose={workflows.closeRecordDialog}
        />
      ) : null}
    </>
  );
}
