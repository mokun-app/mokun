/**
 * Composer editor — Palatino at the chat font size, 16 px side inset
 * (placeholder sits top-left at the same origin as typed text), auto-growing
 * from one line to 40 % of the window; past that an expand toggle raises the
 * ceiling to 70 %. The pointer-coarse 16 px font lives in `composer.css`.
 */

import type { ClipboardEvent, CSSProperties, JSX, KeyboardEvent } from "react";
import { forwardRef, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  composerHighlightSegments,
  type ComposerHighlightToken
} from "../../domain/composer-highlight.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { paletteFor, withAlpha, type ThemeMode, radii, iconSizes } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { bodyText, type BodyText, type ProseFace } from "./prose-face.js";

export interface ComposerTextAreaProps {
  mode: ThemeMode;
  value: string;
  placeholder: string;
  fontSize: number;
  /** Body face of the surface the composer belongs to. */
  face?: ProseFace;
  disabled: boolean;
  onChange: (value: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste?: ((event: ClipboardEvent<HTMLTextAreaElement>) => void) | undefined;
  /** Tinted `#file` runs (`composerHighlightTokens`); a leading `/command` stays plain. */
  highlights?: readonly ComposerHighlightToken[];
}

/** Vertical inset above and below the text; the side inset is `INSET_X`. */
const INSET_Y = 14;
/**
 * CSS centers glyphs in the line box (half-leading above); NSTextView puts the
 * spare leading below the baseline. Moving 2px of the vertical inset from the
 * bottom to the top lands the baseline where AppKit draws it.
 */
const BASELINE_SHIFT = 2;
const INSET_X = 16;
/**
 * Room for the expand toggle on the first line.
 * @provenance design — the 28 px toggle plus its 8 px inset and a gap.
 */
const TOGGLE_INSET = 48;
/**
 * Share of the window the field may take before it scrolls.
 * @provenance design — tall enough for a long prompt, short enough to leave the transcript visible.
 */
const GROW_SHARE = 0.4;
/**
 * Share of the window once the editor is expanded.
 * @provenance design — Swift `ComposerLayoutBudget.expandedFieldShare`.
 */
const EXPANDED_SHARE = 0.6;
/**
 * A window this short still gets a usable field.
 * @provenance design — Swift `ComposerLayoutBudget.fieldFloor`.
 */
const FIELD_FLOOR = 120;
/**
 * Content this tall (about five lines) offers the expand toggle.
 * @provenance design — Swift `ComposerLayoutBudget.expandToggleContentHeight`.
 */
const EXPAND_TOGGLE_CONTENT = 112;

/**
 * The field's height bounds for a window height (Swift `ComposerLayoutBudget`):
 * expanded, the editor takes its whole share (`min` = `max`); otherwise it grows
 * from one line up to `max`.
 */
export function fieldHeightBounds(
  viewportHeight: number,
  expanded: boolean
): { min: number | null; max: number } {
  const max = Math.max(
    FIELD_FLOOR,
    Math.round(viewportHeight * (expanded ? EXPANDED_SHARE : GROW_SHARE))
  );
  return { min: expanded ? max : null, max };
}

/** The toggle shows from about five lines on, and stays while expanded so the editor can shrink again. */
export function showsExpandToggle(contentHeight: number, expanded: boolean): boolean {
  return expanded || contentHeight >= EXPAND_TOGGLE_CONTENT;
}

/** Single-line height ≈ 1.3 × point size: Palatino/Pagella (NSLayoutManager) and Geist Sans alike. */
export function composerLineHeight(fontSize: number): number {
  return Math.ceil(fontSize * 1.3);
}

/** Box and type shared by the textarea and its highlight backdrop, so their lines wrap alike. */
function fieldMetrics(text: BodyText, lineHeight: number, showToggle: boolean): CSSProperties {
  return {
    boxSizing: "border-box",
    padding: `${INSET_Y + BASELINE_SHIFT}px ${INSET_X}px ${INSET_Y - BASELINE_SHIFT}px`,
    paddingInlineEnd: showToggle ? TOGGLE_INSET : INSET_X,
    margin: 0,
    border: "none",
    fontFamily: text.fontFamily,
    fontSize: text.fontSize,
    lineHeight: `${lineHeight}px`,
    textAlign: "start",
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
    wordBreak: "normal"
  };
}

function composerFieldClass(base: string, text: BodyText): string {
  return text.className ? `${base} ${text.className}` : base;
}

export const ComposerTextArea = forwardRef<HTMLTextAreaElement, ComposerTextAreaProps>(
  function ComposerTextArea(
    {
      mode,
      value,
      placeholder,
      fontSize,
      face = "serif",
      disabled,
      onChange,
      onKeyDown,
      onPaste,
      highlights = []
    },
    forwarded
  ): JSX.Element {
    const palette = paletteFor(mode);
    const localRef = useRef<HTMLTextAreaElement | null>(null);
    const backdropRef = useRef<HTMLDivElement | null>(null);
    const text = bodyText(face, fontSize);
    const lineHeight = composerLineHeight(text.fontSize);
    const minHeight = lineHeight + INSET_Y * 2;
    const [expanded, setExpanded] = useState(false);
    const [contentHeight, setContentHeight] = useState(0);
    const showToggle = showsExpandToggle(contentHeight, expanded);
    const segments = useMemo(
      () => composerHighlightSegments(value, highlights),
      [value, highlights]
    );

    const syncBackdrop = (): void => {
      const el = localRef.current;
      const backdrop = backdropRef.current;
      if (!el || !backdrop) return;
      // A visible scrollbar narrows the textarea's text box; keep the wrap width equal.
      backdrop.style.insetInlineEnd = `${el.offsetWidth - el.clientWidth}px`;
      backdrop.scrollTop = el.scrollTop;
    };

    useLayoutEffect(() => {
      const el = localRef.current;
      if (!el) return;
      const bounds = fieldHeightBounds(window.innerHeight, expanded);
      el.style.height = "auto";
      const floor = Math.max(minHeight, bounds.min ?? 0);
      el.style.height = `${Math.min(Math.max(el.scrollHeight, floor), bounds.max)}px`;
      el.style.overflowY = el.scrollHeight > bounds.max ? "auto" : "hidden";
      setContentHeight(el.scrollHeight);
      syncBackdrop();
    }, [value, minHeight, expanded]);

    const metrics = fieldMetrics(text, lineHeight, showToggle);

    return (
      <div style={{ position: "relative" }}>
        <div
          ref={backdropRef}
          aria-hidden="true"
          data-testid="composer-highlight-backdrop"
          dir="auto"
          className={composerFieldClass("cx-composer-field", text)}
          style={{
            ...metrics,
            position: "absolute",
            inset: 0,
            overflow: "hidden",
            pointerEvents: "none",
            color: palette.ink
          }}
        >
          {segments.map((segment, index) =>
            segment.kind ? (
              <span
                key={index}
                data-highlight={segment.kind}
                style={{
                  color: palette.accent,
                  background: withAlpha(palette.accent, 0.14),
                  borderRadius: radii.inlineCode
                }}
              >
                {segment.text}
              </span>
            ) : (
              <span key={index}>{segment.text}</span>
            )
          )}
        </div>
        <textarea
          ref={(node) => {
            localRef.current = node;
            if (typeof forwarded === "function") forwarded(node);
            else if (forwarded) forwarded.current = node;
          }}
          aria-label={uiText("chat.composer.message")}
          dir="auto"
          rows={1}
          value={value}
          disabled={disabled}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onScroll={syncBackdrop}
          className={composerFieldClass("cx-composer-input cx-composer-field", text)}
          style={{
            ...metrics,
            position: "relative",
            display: "block",
            width: "100%",
            minHeight,
            resize: "none",
            background: "transparent",
            // Glyphs come from the backdrop; the caret stays ink.
            color: "transparent",
            caretColor: palette.ink,
            overflowY: "hidden"
          }}
        />
        {showToggle ? (
          <button
            type="button"
            className="cx-chrome-btn"
            aria-pressed={expanded}
            aria-label={uiText(expanded ? "composer.collapseEditor" : "composer.expandEditor")}
            title={uiText(expanded ? "composer.collapseEditor" : "composer.expandEditor")}
            onClick={() => setExpanded((open) => !open)}
            style={{
              position: "absolute",
              top: 8,
              insetInlineEnd: 8,
              width: 28,
              height: 28,
              borderRadius: radii.row,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              color: palette.inkSecondary
            }}
          >
            <PhosphorGlyph id={expanded ? "arrows-in" : "arrows-out"} size={iconSizes.control} />
          </button>
        ) : null}
      </div>
    );
  }
);
