/**
 * The window a running thought streams into: a frame of twelve caption lines in the rail ink,
 * fixed from the first token so the rows below never move while the thought grows. Text fills it
 * from the top, then scrolls up with the newest text at the bottom, the top line faded out so
 * text scrolls in softly. A control under it grows
 * the window to the whole text (no clip, no fade), which then keeps following the newest text.
 * The stream is plain text; the finished thought, once opened, keeps full markdown.
 */

import type { JSX } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { fontStacks, paletteFor, typeScale, type ThemeMode } from "../../ui/theme/tokens.js";

/**
 * Lines of the live thought window: a paragraph of reasoning reads in one glance.
 * @provenance design
 */
const WINDOW_LINES = 12;
/**
 * Line height of the live thought window, in em.
 * @provenance design
 */
const LINE_HEIGHT = 1.4;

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
  /** The text overflows the frame: the window can open to the whole thought. */
  clipped: boolean;
  /** The top line fades out: the text scrolls inside a fixed frame. */
  fade: boolean;
}

/** The frame is as tall as its line budget whatever the text length; only the whole-text view follows the text. */
export function liveThoughtFrame(whole: number, max: number, full: boolean): LiveThoughtFrame {
  const clipped = whole > max + 1;
  return {
    height: full ? whole : max,
    offset: full ? 0 : Math.min(0, max - whole),
    clipped,
    fade: !full && clipped
  };
}

export function LiveThoughtWindow({
  mode,
  text,
  uiSize,
  full = false,
  onFullChange
}: {
  mode: ThemeMode;
  text: string;
  uiSize: number;
  /** The window shows the whole text instead of its last lines. */
  full?: boolean;
  onFullChange?: (full: boolean) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const size = Math.min(typeScale.caption, uiSize);
  const windowRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const plain = plainReasoning(text);
  const [clipped, setClipped] = useState(false);
  // The window follows the text through the DOM, not through state: a streamed chunk renders once,
  // and the observer sets the text's offset and the fade (and, whole-text view only, the height)
  // before the next paint.
  useLayoutEffect(() => {
    const box = windowRef.current;
    const body = textRef.current;
    if (!box || !body) return;
    const fit = (): void => {
      const fontSize = parseFloat(getComputedStyle(box).fontSize) || size;
      const frame = liveThoughtFrame(
        body.offsetHeight,
        fontSize * LINE_HEIGHT * WINDOW_LINES,
        full
      );
      box.style.height = `${frame.height}px`;
      body.style.transform = `translateY(${frame.offset}px)`;
      box.dataset["fade"] = String(frame.fade);
      setClipped(frame.clipped);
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
  }, [full, size]);
  const view = (
    <div
      ref={windowRef}
      className="cx-live-thought"
      data-role="thinking-body"
      data-live="true"
      data-armed="false"
      style={{
        ...(full ? {} : { height: `${WINDOW_LINES * LINE_HEIGHT}em` }),
        overflow: "hidden",
        fontFamily: fontStacks.chrome,
        fontSize: size,
        lineHeight: LINE_HEIGHT,
        color: palette.railInk,
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere"
      }}
    >
      <div ref={textRef} className="cx-live-thought-text">
        {plain}
      </div>
    </div>
  );
  if (!onFullChange || (!clipped && !full)) return view;
  return (
    <>
      {view}
      <button
        type="button"
        data-role="thought-full-toggle"
        onClick={() => onFullChange(!full)}
        style={{
          display: "block",
          marginTop: 4,
          padding: 0,
          border: 0,
          background: "transparent",
          cursor: "default",
          fontFamily: fontStacks.chrome,
          fontSize: size,
          color: palette.railInk
        }}
      >
        {full ? uiText("chat.thinking.showLess") : uiText("chat.thinking.showFull")}
      </button>
    </>
  );
}
