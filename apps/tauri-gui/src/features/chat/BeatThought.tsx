/**
 * The thought of one beat, in the UI face and the secondary ink. While it streams (and as the
 * newest thought of a live turn) it reads through a window of eight lines; every other finished
 * thought shows its last two whole lines (`ThoughtTail`); a click opens the whole markdown thought
 * and a second one returns to the automatic view.
 */

import type { JSX } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { fontStacks, paletteFor, radii, type ThemeMode } from "../../ui/theme/tokens.js";
import {
  foldThought,
  THOUGHT_TAIL_LINES,
  THOUGHT_WINDOW_LINES,
  thoughtTail,
  type ThoughtMode
} from "./beat-thought.js";
import { LIVE_THOUGHT_LINE_HEIGHT, LiveThoughtWindow } from "./LiveThoughtWindow.js";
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
      // The "Show less" is quiet: it shows while the pointer is over the thought or it has focus.
      <div
        data-role="beat-thought"
        data-mode="full"
        className="cx-thought-full"
        style={{ minWidth: 0 }}
      >
        <div data-role="thinking-body" style={{ maxHeight: FULL_MAX_HEIGHT, overflowY: "auto" }}>
          <MarkdownRenderer mode={mode} text={text} fontSize={uiSize} chrome="rail" />
        </div>
        <button
          type="button"
          data-role="thought-less"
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
        {thought === "window" ? (
          <LiveThoughtWindow mode={mode} text={text} uiSize={uiSize} lines={THOUGHT_WINDOW_LINES} />
        ) : (
          <ThoughtTail mode={mode} text={text} uiSize={uiSize} />
        )}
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

/**
 * A finished thought's last lines: the whole lines it ends on at the beat's width, paragraph breaks
 * folded and "…" in front, so its first line is a real one beside the beat's dot. A hidden probe of
 * the same width measures each candidate; before the first measure (and without layout) it is the
 * whole folded thought, which the line clamp cuts.
 */
function ThoughtTail({
  mode,
  text,
  uiSize
}: {
  mode: ThemeMode;
  text: string;
  uiSize: number;
}): JSX.Element {
  const palette = paletteFor(mode);
  const probeRef = useRef<HTMLDivElement>(null);
  const folded = foldThought(text);
  const [shown, setShown] = useState(folded);
  useLayoutEffect(() => {
    const probe = probeRef.current;
    if (!probe) return;
    let width = -1;
    const fit = (): void => {
      if (probe.clientWidth === width) return;
      width = probe.clientWidth;
      const line =
        parseFloat(getComputedStyle(probe).lineHeight) || uiSize * LIVE_THOUGHT_LINE_HEIGHT;
      const fits = (candidate: string): boolean => {
        probe.textContent = candidate;
        return probe.offsetHeight <= line * THOUGHT_TAIL_LINES + 1;
      };
      setShown(width > 0 ? thoughtTail(folded, fits) : folded);
      probe.textContent = "";
    };
    fit();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    observer?.observe(probe);
    return () => observer?.disconnect();
  }, [folded, uiSize]);
  const face = {
    fontFamily: fontStacks.chrome,
    fontSize: uiSize,
    lineHeight: LIVE_THOUGHT_LINE_HEIGHT,
    overflowWrap: "anywhere"
  } as const;
  return (
    <div style={{ position: "relative" }}>
      <div
        ref={probeRef}
        aria-hidden="true"
        style={{ ...face, position: "absolute", insetInline: 0, top: 0, visibility: "hidden" }}
      />
      <div
        data-role="thinking-body"
        data-lines={THOUGHT_TAIL_LINES}
        style={{
          ...face,
          color: palette.inkSecondary,
          display: "-webkit-box",
          WebkitBoxOrient: "vertical",
          WebkitLineClamp: THOUGHT_TAIL_LINES,
          overflow: "hidden"
        }}
      >
        {shown}
      </div>
    </div>
  );
}
