/**
 * The thought of one beat, in the UI face and the secondary ink. While it streams (and as the
 * newest thought of a live turn) it reads through a window of eight lines; every other finished
 * thought shows its last two; a click opens the whole markdown thought and a second one returns
 * to the automatic view. The window and the tail are one element, so the change between them
 * eases the height instead of cutting it.
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { fontStacks, paletteFor, radii, type ThemeMode } from "../../ui/theme/tokens.js";
import { THOUGHT_TAIL_LINES, THOUGHT_WINDOW_LINES, type ThoughtMode } from "./beat-thought.js";
import { LiveThoughtWindow } from "./LiveThoughtWindow.js";
import { MarkdownRenderer } from "./MarkdownRenderer.js";

/**
 * Tallest a thought read in full grows before it scrolls.
 * @provenance design
 */
const FULL_MAX_HEIGHT = 320;

export function BeatThought({
  mode,
  uiSize,
  text,
  thought,
  notice,
  onToggle
}: {
  mode: ThemeMode;
  uiSize: number;
  text: string;
  thought: ThoughtMode;
  /** Said under a streaming thought that was cut to its latest excerpt. */
  notice?: string | undefined;
  onToggle: () => void;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  const control = {
    padding: 0,
    border: 0,
    background: "transparent",
    textAlign: "start",
    cursor: "default",
    fontFamily: fontStacks.chrome,
    fontSize: uiSize
  } as const;
  if (thought === "hidden") {
    return (
      <button
        type="button"
        data-role="beat-thought-open"
        aria-expanded={false}
        onClick={onToggle}
        style={{ ...control, color: palette.railInk }}
      >
        {uiText("chat.thinking.thought")}
      </button>
    );
  }
  if (!text.trim()) return null;
  if (thought === "full") {
    return (
      <div data-role="beat-thought" data-mode="full" style={{ minWidth: 0 }}>
        <div data-role="thinking-body" style={{ maxHeight: FULL_MAX_HEIGHT, overflowY: "auto" }}>
          <MarkdownRenderer mode={mode} text={text} fontSize={uiSize} chrome="rail" />
        </div>
        <button
          type="button"
          aria-expanded={true}
          onClick={onToggle}
          style={{ ...control, marginTop: 4, color: palette.railInk }}
        >
          {uiText("chat.thinking.showLess")}
        </button>
      </div>
    );
  }
  return (
    <div data-role="beat-thought" data-mode={thought} style={{ minWidth: 0 }}>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={false}
        title={uiText("chat.thinking.showFull")}
        className="cx-hover-row"
        onClick={onToggle}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onToggle();
          }
        }}
        style={{ cursor: "default", borderRadius: radii.segment }}
      >
        <LiveThoughtWindow
          mode={mode}
          text={text}
          uiSize={uiSize}
          lines={thought === "window" ? THOUGHT_WINDOW_LINES : THOUGHT_TAIL_LINES}
        />
      </div>
      {notice ? (
        <div
          role="note"
          style={{
            fontFamily: fontStacks.chrome,
            fontSize: uiSize - 3,
            lineHeight: 1.4,
            color: palette.railInk
          }}
        >
          {notice}
        </div>
      ) : null}
    </div>
  );
}
