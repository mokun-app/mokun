/**
 * The chip over an incognito chat's transcript (Swift `IncognitoChip`): ghost glyph and
 * "Incognito · deleted when you leave", centered on the window axis. Clicking asks first, then
 * leaves — a normal chat starts and the runtime purges the incognito one
 * (`agent/session/incognito-sessions.ts`).
 */

import { useState, type JSX } from "react";
import { AlertDialog } from "../../ui/primitives/AlertDialog.js";
import { Chip } from "../../ui/primitives/Chip.js";
import { windowAxisColumnStyle } from "../../ui/primitives/window-axis.js";
import { type ThemeMode, typeScale } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export function IncognitoChip({
  mode,
  onLeave
}: {
  mode: ThemeMode;
  /** Starts a normal chat (the incognito one is deleted when focus leaves it). */
  onLeave: () => Promise<void>;
}): JSX.Element {
  const [asking, setAsking] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const leave = (): void => {
    setAsking(false);
    setLeaving(true);
    void onLeave().finally(() => setLeaving(false));
  };
  return (
    <div
      style={{
        ...windowAxisColumnStyle(typeScale.contentColumnWidth),
        flexShrink: 0,
        display: "flex",
        justifyContent: "center",
        padding: "12px 16px 8px",
        boxSizing: "border-box"
      }}
    >
      <Chip
        mode={mode}
        tone="accent"
        size="compact"
        glyph="ghost"
        disabled={leaving}
        onClick={() => setAsking(true)}
      >
        {uiText("shell.incognito.chip")}
      </Chip>
      {asking ? (
        <AlertDialog
          mode={mode}
          title={uiText("shell.incognito.leaveTitle")}
          message={uiText("shell.incognito.leaveMessage")}
          onDismiss={() => setAsking(false)}
          actions={[
            {
              label: uiText("nav.sessionList.cancel"),
              role: "cancel",
              onSelect: () => setAsking(false)
            },
            {
              label: uiText("shell.incognito.leaveAction"),
              role: "destructive",
              actionId: "session.delete",
              onSelect: leave
            }
          ]}
        />
      ) : null}
    </div>
  );
}
