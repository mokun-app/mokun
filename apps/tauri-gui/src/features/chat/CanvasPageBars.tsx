/**
 * The strips under a Canvas page: a deck's slide stepper and the line an
 * export leaves (a recording's progress, what was saved, why it failed).
 * The film bar is the Design preview's own (`DesignMotionBar`).
 */

import type { JSX } from "react";
import type { DesignDeckPosition } from "../../domain/design-presenter.js";
import { DesignSlideStepper } from "../design/DesignSlideStepper.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  paletteFor,
  withAlpha,
  type ThemeMode,
  tileSizes,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

function stripStyle(mode: ThemeMode) {
  return {
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "4px 12px",
    borderTop: `1px solid ${withAlpha(paletteFor(mode).borderSoft, 0.75)}`
  } as const;
}

/** Previous / next around "Slide 3 of 12" for a deck page. */
export function CanvasDeckBar(props: {
  mode: ThemeMode;
  deck: DesignDeckPosition;
  onGo: (direction: -1 | 1) => void;
}): JSX.Element {
  return (
    <div
      role="group"
      aria-label={uiText("design.presenter.label")}
      data-canvas-deck-bar=""
      style={{ ...stripStyle(props.mode), justifyContent: "center" }}
    >
      <div style={{ width: "min(100%, 260px)" }}>
        <DesignSlideStepper mode={props.mode} deck={props.deck} onGo={props.onGo} />
      </div>
    </div>
  );
}

/** What an export says right now: a failure, the recording's progress, or what was saved. */
export function CanvasExportLine(props: {
  mode: ThemeMode;
  error: string | null;
  progress: string | null;
  notice: string | null;
  onDismissError: () => void;
  onDismissNotice: () => void;
}): JSX.Element | null {
  const palette = paletteFor(props.mode);
  const text = props.error ?? props.progress ?? props.notice;
  if (text === null) return null;
  const dismiss = props.error
    ? props.onDismissError
    : props.progress
      ? null
      : props.onDismissNotice;
  return (
    <div
      role={props.error ? "alert" : "status"}
      data-canvas-export-line=""
      style={{ ...stripStyle(props.mode), ...sizeStyle("caption") }}
    >
      <span
        title={text}
        style={{
          flex: 1,
          minWidth: 0,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          color: props.error ? palette.danger : palette.inkSecondary
        }}
      >
        {text}
      </span>
      {dismiss ? (
        <ToolbarButton
          mode={props.mode}
          label={uiText("design.bar.dismiss")}
          glyph="x"
          size={tileSizes.xs}
          glyphSize={iconSizes.chevron}
          onClick={dismiss}
        />
      ) : null}
    </div>
  );
}
