/**
 * "Record a browser workflow" for the browser pane: names a recording before
 * it starts. The runtime records the pane's steps (the user's own clicks and
 * typing too) through `browserPaneRecord`; stopping saves it to
 * `.mokun/workflows/`. Swift parity: `BrowserWorkflowRecordSheet`.
 */

import { TextField } from "../../ui/primitives/TextField.js";
import { useState, type JSX } from "react";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export interface BrowserWorkflowRecordDialogProps {
  mode: ThemeMode;
  /** Starts the recording under the chosen name. */
  onStart: (name: string) => void;
  onClose: () => void;
}

export function BrowserWorkflowRecordDialog({
  mode,
  onStart,
  onClose
}: BrowserWorkflowRecordDialogProps): JSX.Element {
  const [name, setName] = useState("");
  const trimmed = name.trim();

  const start = (): void => {
    if (!trimmed) return;
    onStart(trimmed);
    onClose();
  };

  return (
    <Dialog
      mode={mode}
      title={uiText("browser.pane.recordTitle")}
      subtitle={uiText("browser.pane.recordHint")}
      onClose={onClose}
      width={420}
      footer={
        <>
          <Button mode={mode} variant="secondary" onClick={onClose}>
            {uiText("browser.pane.cancel")}
          </Button>
          <Button mode={mode} variant="primary" onClick={start} disabled={!trimmed}>
            {uiText("browser.pane.recordStart")}
          </Button>
        </>
      }
    >
      <TextField
        mode={mode}
        fluid
        autoFocus
        value={name}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") start();
        }}
        placeholder={uiText("browser.pane.recordName")}
        aria-label={uiText("browser.pane.recordName")}
      />
    </Dialog>
  );
}
