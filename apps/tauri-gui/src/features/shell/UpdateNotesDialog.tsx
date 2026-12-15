/**
 * What a staged update changes, rendered from the release's Markdown notes,
 * with Later and Restart. The version is the title; the notes scroll inside
 * the dialog body when they are long.
 */

import type { JSX } from "react";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { typeScale, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { MarkdownRenderer } from "../chat/MarkdownRenderer.js";

export interface UpdateNotesDialogProps {
  mode: ThemeMode;
  version: string;
  notes: string;
  onRestart: () => void;
  onLater: () => void;
}

export function UpdateNotesDialog({
  mode,
  version,
  notes,
  onRestart,
  onLater
}: UpdateNotesDialogProps): JSX.Element {
  return (
    <Dialog
      mode={mode}
      title={uiText("app.update.dialogTitle", { version })}
      width={480}
      onClose={onLater}
      footer={
        <>
          <Button mode={mode} variant="ghost" onClick={onLater}>
            {uiText("app.update.later")}
          </Button>
          <Button mode={mode} variant="primary" onClick={onRestart}>
            {uiText("app.update.restart")}
          </Button>
        </>
      }
    >
      <MarkdownRenderer mode={mode} text={notes} fontSize={typeScale.bodySmall} chrome="ink" />
    </Dialog>
  );
}
