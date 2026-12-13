/**
 * In-thread find card — a floating rounded card (toast look: panel fill,
 * borderSoft stroke, soft shadow) that `ChatView` overlays top-trailing on
 * the transcript; chevrons and close are toolbar buttons. Presentational:
 * matching and index state live in `ChatView` via `domain/transcript-find.ts`.
 * Reference: `Chat/ChatTranscriptFindBar.swift`.
 */

import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ToolbarButton, ToolbarSeparator } from "../../ui/primitives/ToolbarButton.js";
import {
  controlSizes,
  fontStacks,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  elevation,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { paddingBox } from "../../ui/theme/logical-box.js";

export interface TranscriptFindBarProps {
  mode: ThemeMode;
  query: string;
  matchCount: number;
  activeIndex: number;
  onQueryChange: (query: string) => void;
  onNext: () => void;
  onPrevious: () => void;
  onDismiss: () => void;
}

function matchLabel(query: string, matchCount: number, activeIndex: number): string {
  if (query.trim().length === 0) return "";
  if (matchCount === 0) return uiText("chat.find.noMatches");
  return uiText("chat.find.position", { index: activeIndex + 1, total: matchCount });
}

export function TranscriptFindBar({
  mode,
  query,
  matchCount,
  activeIndex,
  onQueryChange,
  onNext,
  onPrevious,
  onDismiss
}: TranscriptFindBarProps): JSX.Element {
  const palette = paletteFor(mode);
  const disabled = matchCount === 0;

  return (
    <div
      className="cx-fade-in"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        width: "min(420px, 100%)",
        boxSizing: "border-box",
        ...paddingBox("6px", "12px", "6px"),
        borderRadius: radii.cluster,
        background: palette.panelBackground,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
        boxShadow: elevation("overlay")
      }}
    >
      <span
        style={{ color: palette.inkMuted, display: "inline-flex", flexShrink: 0 }}
        aria-hidden="true"
      >
        <PhosphorGlyph id="magnifying-glass" size={iconSizes.inline} />
      </span>
      <input
        type="text"
        autoFocus
        aria-label={uiText("chat.find.label")}
        placeholder={uiText("chat.find.label")}
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            onNext();
          }
        }}
        style={{
          flex: 1,
          minWidth: 0,
          height: 28,
          border: "none",
          background: "transparent",
          color: palette.ink,
          padding: 0,
          ...sizeStyle("label"),
          fontFamily: fontStacks.chrome
        }}
      />
      <span
        role="status"
        style={{
          minWidth: 52,
          textAlign: "end",
          fontFamily: fontStacks.chrome,
          ...sizeStyle("caption", "medium"),
          fontVariantNumeric: "tabular-nums",
          color: palette.inkMuted,
          flexShrink: 0
        }}
      >
        {matchLabel(query, matchCount, activeIndex)}
      </span>
      <ToolbarSeparator mode={mode} />
      <ToolbarButton
        mode={mode}
        label={uiText("chat.find.previous")}
        glyph="caret-up"
        size={controlSizes.miniIcon}
        disabled={disabled}
        onClick={onPrevious}
      />
      <ToolbarButton
        mode={mode}
        label={uiText("chat.find.next")}
        glyph="caret-down"
        size={controlSizes.miniIcon}
        disabled={disabled}
        onClick={onNext}
      />
      <ToolbarButton
        mode={mode}
        label={uiText("chat.find.close")}
        glyph="x"
        size={controlSizes.miniIcon}
        onClick={onDismiss}
      />
    </div>
  );
}
