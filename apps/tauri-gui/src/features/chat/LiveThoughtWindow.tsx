/**
 * The window a thought is read through: its last `lines` lines in the UI face and the secondary
 * ink, as tall as the text up to that budget. Once the text overflows it is bottom-anchored (the
 * newest lines stay in view) and its top line fades out, so text scrolls in softly. A running
 * thought uses the long budget, a finished one the short tail; a change of budget eases the
 * height. The stream is plain text; a thought the reader opens in full is markdown instead.
 */

import type { JSX } from "react";
import { useLayoutEffect, useRef } from "react";
import { fontStacks, paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";

/**
 * Line height of a thought window and tail, in em.
 * @provenance design
 */
export const LIVE_THOUGHT_LINE_HEIGHT = 1.45;

/** Markdown markers a streamed thought carries (heading hashes, emphasis, code ticks); the words stay. */
export function plainReasoning(text: string): string {
  return text
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/(\*\*|__)(.*?)\1/gs, "$2")
    .replace(/`+/g, "");
}

export interface LiveThoughtFrame {
  /** Height of the window box, px. */
  height: number;
  /** Vertical offset of the text inside the box, px (0, or negative once the text overflows). */
  offset: number;
  /** The top line fades out: the text scrolls inside a full frame. */
  fade: boolean;
}

/** The frame is as tall as the text up to its line budget; beyond it the newest text stays in view. */
export function liveThoughtFrame(whole: number, max: number): LiveThoughtFrame {
  return {
    height: Math.min(whole, max),
    offset: Math.min(0, max - whole),
    fade: whole > max + 1
  };
}

export function LiveThoughtWindow({
  mode,
  text,
  uiSize,
  lines
}: {
  mode: ThemeMode;
  text: string;
  uiSize: number;
  /** The line budget: the window never grows past it. */
  lines: number;
}): JSX.Element {
  const palette = paletteFor(mode);
  const windowRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const plain = plainReasoning(text);
  // The window follows the text through the DOM, not through state: a streamed chunk renders once,
  // and the observer sets the box height, the text's offset and the fade before the next paint.
  useLayoutEffect(() => {
    const box = windowRef.current;
    const body = textRef.current;
    if (!box || !body) return;
    const fit = (): void => {
      const fontSize = parseFloat(getComputedStyle(box).fontSize) || uiSize;
      const frame = liveThoughtFrame(
        body.offsetHeight,
        fontSize * LIVE_THOUGHT_LINE_HEIGHT * lines
      );
      box.style.height = `${frame.height}px`;
      body.style.transform = `translateY(${frame.offset}px)`;
      box.dataset["fade"] = String(frame.fade);
    };
    fit();
    const arm = window.requestAnimationFrame(() => {
      box.dataset["armed"] = "true";
    });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    observer?.observe(body);
    return () => {
      window.cancelAnimationFrame(arm);
      observer?.disconnect();
    };
  }, [lines, uiSize]);
  return (
    <div
      ref={windowRef}
      className="cx-live-thought"
      data-role="thinking-body"
      data-lines={lines}
      data-armed="false"
      style={{
        overflow: "hidden",
        fontFamily: fontStacks.chrome,
        fontSize: uiSize,
        lineHeight: LIVE_THOUGHT_LINE_HEIGHT,
        color: palette.inkSecondary,
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere"
      }}
    >
      <div ref={textRef} className="cx-live-thought-text">
        {plain}
      </div>
    </div>
  );
}
