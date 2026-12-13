/**
 * The agent's file changed since the editor loaded it (`agent_changed`): nothing was written.
 * The person chooses between the file as it is now and the form they are looking at.
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { NoticeCard } from "../interactions/NoticeCard.js";

export function AgentChangedNotice({
  mode,
  busy,
  onReload,
  onSaveAnyway
}: {
  mode: ThemeMode;
  busy: boolean;
  onReload: () => void;
  onSaveAnyway: () => void;
}): JSX.Element {
  return (
    <NoticeCard
      mode={mode}
      tone="warning"
      role="alert"
      margin="0"
      title={uiText("agents.editor.changedTitle")}
      actions={
        <>
          <Button mode={mode} size="compact" disabled={busy} onClick={onReload}>
            {uiText("actions.pageReload")}
          </Button>
          <Button mode={mode} size="compact" variant="ghost" disabled={busy} onClick={onSaveAnyway}>
            {uiText("agents.editor.saveAnyway")}
          </Button>
        </>
      }
    >
      {uiText("agents.editor.changedMessage")}
    </NoticeCard>
  );
}
