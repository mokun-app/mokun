/**
 * The slim strip while presenting: end the presentation, the
 * shown page's name and "2 / 3" with previous / next — the same steps as
 * ←/→. A deck page adds the presenter view toggle. Everything else of the
 * preview bar waits until the presentation ends.
 */

import type { JSX } from "react";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { CANVAS_CHROME } from "../chat/ChatCanvasPane.js";
import { uiText } from "../../i18n/ui-text.js";

export function DesignPresentBar(props: {
  mode: ThemeMode;
  title: string;
  /** 1-based position among the design's pages, and their count. */
  position: number;
  count: number;
  onStep: (direction: -1 | 1) => void;
  onExit: () => void;
  /** A deck page: the presenter view (notes, next slide, clock) can be turned on. */
  presenter?: { on: boolean; onToggle: () => void } | undefined;
}): JSX.Element {
  const { mode } = props;
  const palette = paletteFor(mode);
  const several = props.count > 1;
  return (
    <div
      role="toolbar"
      aria-label={uiText("design.present.label")}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        padding: "6px 8px",
        minHeight: CANVAS_CHROME.headerHeight,
        boxSizing: "border-box",
        flexShrink: 0
      }}
    >
      <ToolbarButton
        mode={mode}
        label={uiText("design.present.end")}
        glyph="x"
        text={uiText("design.present.endText")}
        onClick={props.onExit}
      />
      <span style={{ flex: 1 }} />
      {several ? (
        <ToolbarButton
          mode={mode}
          label={uiText("design.present.previous")}
          glyph="caret-left"
          onClick={() => props.onStep(-1)}
        />
      ) : null}
      <span
        title={props.title}
        style={{
          minWidth: 0,
          maxWidth: 320,
          ...sizeStyle("label", "semibold"),
          color: palette.ink,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis"
        }}
      >
        {props.title}
      </span>
      {several ? (
        <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
          {props.position} / {props.count}
        </span>
      ) : null}
      {several ? (
        <ToolbarButton
          mode={mode}
          label={uiText("design.present.next")}
          glyph="caret-right"
          onClick={() => props.onStep(1)}
        />
      ) : null}
      <span style={{ flex: 1 }} />
      {props.presenter ? (
        <ToolbarButton
          mode={mode}
          label={uiText("design.presenter.toggle")}
          glyph="rows"
          text={uiText("design.presenter.toggleText")}
          pressed={props.presenter.on}
          onClick={props.presenter.onToggle}
        />
      ) : (
        <span style={{ width: 60 }} />
      )}
    </div>
  );
}
