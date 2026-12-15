/**
 * What a Settings page shows when it has nothing to edit on this tab: one line and, where there is
 * one, the way to the place that has it.
 */

import type { JSX } from "react";
import { SHELL_MODAL_METRICS } from "../application/derived/shell-modal-metrics.js";
import { Button } from "../ui/primitives/Button.js";
import { paletteFor, roleStyle, type ThemeMode } from "../ui/theme/tokens.js";

export function PageNote({
  mode,
  text,
  action
}: {
  mode: ThemeMode;
  text: string;
  action: { label: string; run: () => void } | null;
}): JSX.Element {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-start",
        gap: 12,
        padding: `8px ${SHELL_MODAL_METRICS.contentInset}px`
      }}
    >
      <p style={{ margin: 0, ...roleStyle("body"), color: paletteFor(mode).inkMuted }}>{text}</p>
      {action ? (
        <Button mode={mode} variant="secondary" size="compact" onClick={action.run}>
          {action.label}
        </Button>
      ) : null}
    </div>
  );
}
