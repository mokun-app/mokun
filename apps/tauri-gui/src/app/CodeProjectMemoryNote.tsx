/**
 * What Memory & search shows on the Code tab: a code project keeps its own memory, so the page names
 * that and, with a project open, offers the way to it.
 */

import type { JSX } from "react";
import { SHELL_MODAL_METRICS } from "../application/derived/shell-modal-metrics.js";
import { uiText } from "../i18n/ui-text.js";
import { Button } from "../ui/primitives/Button.js";
import { paletteFor, roleStyle, type ThemeMode } from "../ui/theme/tokens.js";

export function CodeProjectMemoryNote({
  mode,
  onOpenProjectMemory
}: {
  mode: ThemeMode;
  /** Null while no code project is open: only the line. */
  onOpenProjectMemory: (() => void) | null;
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
      <p style={{ margin: 0, ...roleStyle("body"), color: paletteFor(mode).inkMuted }}>
        {uiText("settings.sharedMemoryCodeNote")}
      </p>
      {onOpenProjectMemory ? (
        <Button mode={mode} variant="secondary" size="compact" onClick={onOpenProjectMemory}>
          {uiText("settings.sharedOpenProjectMemory")}
        </Button>
      ) : null}
    </div>
  );
}
