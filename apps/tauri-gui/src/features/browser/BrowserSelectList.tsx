/**
 * A page's dropdown (`prompt.kind: "select"`): an anchored list under the
 * element the page opened it on. Events stop here; a press outside the list
 * dismisses it.
 */

import type { HTMLAttributes, JSX, RefObject } from "react";
import { promptAnchorBox, type BrowserPagePrompt } from "../../domain/browser-page-prompt.js";
import type { FittedImage } from "../../domain/browser-pane.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  layers,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import type { BrowserPromptAnswer } from "./BrowserPromptOverlay.js";

export interface BrowserSelectListProps {
  mode: ThemeMode;
  prompt: Extract<BrowserPagePrompt, { kind: "select" }>;
  fitted: FittedImage;
  viewport: { width: number; height: number };
  rootRef: RefObject<HTMLDivElement | null>;
  /** Handlers that keep page-bound events from passing through. */
  stop: HTMLAttributes<HTMLDivElement>;
  onAnswer: (answer: BrowserPromptAnswer) => void;
  onCancel: () => void;
}

export function BrowserSelectList({
  mode,
  prompt,
  fitted,
  viewport,
  rootRef,
  stop,
  onAnswer,
  onCancel
}: BrowserSelectListProps): JSX.Element {
  const palette = paletteFor(mode);
  const box = promptAnchorBox(prompt.anchor, fitted, viewport);
  const width = Math.max(box.width, 180);
  return (
    <div
      ref={rootRef}
      {...stop}
      onMouseDown={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) onCancel();
      }}
      style={{ position: "absolute", inset: 0, zIndex: layers.raised }}
    >
      <ul
        role="listbox"
        aria-label={uiText("browser.prompt.options", { site: prompt.site })}
        style={{
          position: "absolute",
          left: box.left,
          top: box.top + box.height + 4,
          width,
          maxHeight: 320,
          overflowY: "auto",
          margin: 0,
          padding: 6,
          listStyle: "none",
          boxSizing: "border-box",
          borderRadius: radii.control,
          background: palette.panelBackground,
          border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
          boxShadow: `0 8px 24px ${withAlpha(palette.shadowInk, 0.16)}`
        }}
      >
        {prompt.options.map((option, index) => {
          const firstOfGroup =
            option.group !== undefined && prompt.options[index - 1]?.group !== option.group;
          return (
            <li key={index}>
              {firstOfGroup ? (
                <div
                  style={{
                    padding: "6px 10px 2px",
                    ...sizeStyle("caption", "semibold"),
                    color: palette.inkMuted
                  }}
                >
                  {option.group}
                </div>
              ) : null}
              <button
                type="button"
                role="option"
                aria-selected={index === prompt.selected}
                disabled={option.disabled}
                className="cx-picker-row"
                data-default={index === prompt.selected ? "" : undefined}
                onClick={() => onAnswer({ accept: true, index })}
                style={{
                  width: "100%",
                  minHeight: 28,
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  padding: `0 8px 0 ${option.group !== undefined ? 16 : 6}px`,
                  border: "none",
                  borderRadius: radii.row,
                  background: "transparent",
                  color: option.disabled ? palette.inkMuted : palette.ink,
                  ...sizeStyle("body"),
                  textAlign: "start",
                  cursor: "default"
                }}
              >
                <span
                  aria-hidden="true"
                  style={{ width: 10, opacity: index === prompt.selected ? 1 : 0 }}
                >
                  ✓
                </span>
                {option.label || " "}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
