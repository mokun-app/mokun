/**
 * "Before / after" over the page: the picture the runtime kept before the
 * agent's first file write next to the page now, with the differences in plain
 * words. The pictures and the differences are the Canvas compare's own view
 * (`CompareResult`, worded Before / Now). Events stop here: nothing reaches the
 * page underneath.
 */

import type { JSX, SyntheticEvent } from "react";
import type { CompareOutcome } from "../../domain/compare-app.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { layers, paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { CompareResult } from "../chat/CanvasCompare.js";

export type BeforeStatus =
  | { phase: "running" }
  | { phase: "failed"; message: string }
  | { phase: "done"; outcome: Extract<CompareOutcome, { kind: "compared" }> };

const stop = (event: SyntheticEvent): void => event.stopPropagation();

export function BrowserCompareBefore({
  mode,
  status,
  onClose
}: {
  mode: ThemeMode;
  status: BeforeStatus;
  onClose: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <section
      aria-label={uiText("browser.beforeAfter.title")}
      onPointerDown={stop}
      onPointerUp={stop}
      onClick={stop}
      onWheel={stop}
      onKeyDown={stop}
      onKeyUp={stop}
      style={{
        position: "absolute",
        inset: 0,
        zIndex: layers.raised,
        overflowY: "auto",
        boxSizing: "border-box",
        padding: "14px 16px",
        display: "flex",
        flexDirection: "column",
        gap: 12,
        background: palette.windowBackground,
        color: palette.ink,
        ...sizeStyle("bodySmall")
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <strong style={sizeStyle("sectionTitle")}>{uiText("browser.beforeAfter.title")}</strong>
        <Button mode={mode} variant="ghost" size="compact" onClick={onClose}>
          {uiText("canvasCompare.back")}
        </Button>
      </div>
      {status.phase === "running" ? (
        <div role="status" style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Spinner size="small" />
          <span>{uiText("canvasCompare.comparing")}</span>
        </div>
      ) : null}
      {status.phase === "failed" ? <InlineError mode={mode}>{status.message}</InlineError> : null}
      {status.phase === "done" ? (
        <CompareResult mode={mode} outcome={status.outcome} side="before" />
      ) : null}
    </section>
  );
}
