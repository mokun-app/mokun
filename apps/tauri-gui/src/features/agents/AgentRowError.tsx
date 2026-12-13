/**
 * The failure of the action on one row (Run now, Pause, opening a result),
 * shown under that row with a retry for the action that failed.
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";

/** A failed row action; `key` names the row (an agent's `source:name`, a result's session id). */
export interface RowError {
  key: string | null;
  message: string;
  retry: (() => void) | null;
}

export function AgentRowError({ mode, error }: { mode: ThemeMode; error: RowError }): JSX.Element {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "0 14px 12px" }}>
      <InlineError mode={mode}>{error.message}</InlineError>
      {error.retry ? (
        <Button mode={mode} size="compact" onClick={error.retry}>
          {uiText("agents.retry")}
        </Button>
      ) : null}
    </div>
  );
}
