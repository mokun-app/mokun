/** "Undo" under a restored checkpoint's notice, until the next message. */

import { useState, type JSX } from "react";

import type { ChatMessage } from "../../domain/presentation.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import type { MessageActionHandlers } from "./message-row-chrome.js";

export function UndoRestoreButton({
  mode,
  message,
  actions
}: {
  mode: ThemeMode;
  message: ChatMessage;
  actions: MessageActionHandlers | undefined;
}): JSX.Element | null {
  const [undoing, setUndoing] = useState(false);
  const undo = actions?.onUndoRewind;
  if (!undo || actions.generating || !message.actions?.includes("undoRewind")) return null;
  return (
    <div style={{ marginTop: 8, display: "flex", justifyContent: "center" }}>
      <Button
        mode={mode}
        variant="secondary"
        size="compact"
        disabled={undoing}
        title={uiText("chat.actions.undoRewindHelp")}
        onClick={() => {
          setUndoing(true);
          void undo().finally(() => setUndoing(false));
        }}
      >
        {uiText("chat.actions.undoRewind")}
      </Button>
    </div>
  );
}
