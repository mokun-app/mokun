/**
 * The editor's run card (under the "Try it out" header of the right-hand
 * column): "Dry run" first, marked as safe — reads run, writes and deletes are only
 * listed (said in its tooltip, like the test run's). "Test run"
 * runs the saved agent for real as a chat ("Save and test" while the form has
 * unsaved changes): it raises no notification and does not count as the "last
 * run", but its side effects really happen. A disabled button waits for what the Save hint beside Save names.
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Badge } from "../../ui/primitives/Badge.js";
import { Button } from "../../ui/primitives/Button.js";
import { paletteFor, radii, type ThemeMode } from "../../ui/theme/tokens.js";

export function AgentTestPanel({
  mode,
  disabled,
  saveFirst,
  busy,
  dryBusy,
  onTest,
  onDryRun
}: {
  mode: ThemeMode;
  disabled: boolean;
  /** The form has unsaved changes: the test run saves them first. */
  saveFirst: boolean;
  busy: boolean;
  dryBusy: boolean;
  onTest: () => void;
  onDryRun: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <section
      aria-label={uiText("agents.editor.runPanel")}
      style={{
        display: "grid",
        gap: 12,
        padding: 16,
        borderRadius: radii.card,
        border: `1px solid ${palette.borderSoft}`,
        background: palette.panelBackground
      }}
    >
      <div style={{ display: "grid", gap: 6 }}>
        <Button
          mode={mode}
          variant="primary"
          disabled={disabled}
          title={uiText("agents.dryRun.note")}
          onClick={onDryRun}
        >
          {dryBusy ? (
            uiText("agents.editor.testing")
          ) : (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              {uiText("agents.dryRun.start")}
              <Badge mode={mode} tone="success">
                {uiText("agents.dryRun.safe")}
              </Badge>
            </span>
          )}
        </Button>
      </div>
      <div style={{ display: "grid", gap: 6 }}>
        <Button
          mode={mode}
          disabled={disabled}
          title={uiText("agents.editor.testNote")}
          onClick={onTest}
        >
          {busy
            ? uiText("agents.editor.testing")
            : saveFirst
              ? uiText("agents.editor.saveAndTest")
              : uiText("agents.editor.testStart")}
        </Button>
      </div>
    </section>
  );
}
