/**
 * The column of an open group's beats and its hairline. Every beat's dot is a mark: it stands on the
 * middle of the capitals of the beat's first line, measured in the DOM, so it sits level with plain
 * text, markdown, the folded thought and a row of calls alike; the column draws the line only between
 * the marks.
 */

import type { JSX, ReactNode, RefObject } from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState
} from "react";
import { radii } from "../../ui/theme/tokens.js";
import { RAIL_PAD, turnActivityMetrics } from "./chat-gutter.js";
import {
  hairlineSegments,
  pixelAligned,
  RAIL_FADE_LENGTH,
  type RailSegment
} from "./rail-hairline.js";

/** Asks the enclosing column to measure its marks again: a beat moved its dot. */
const RailMarksChanged = createContext<(() => void) | null>(null);

interface FaceMetrics {
  /** From the top of a line's text box to its baseline, px. */
  ascent: number;
  /** The height of its capitals, px. */
  cap: number;
}

const faceMetrics = new Map<string, FaceMetrics>();
let measuringContext: CanvasRenderingContext2D | null | undefined;

/** The ascent and capital height of the font `style` sets, as the browser measures them. */
function metricsOf(style: CSSStyleDeclaration): FaceMetrics | null {
  const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const known = faceMetrics.get(font);
  if (known) return known;
  measuringContext ??= document.createElement("canvas").getContext("2d");
  if (!measuringContext) return null;
  measuringContext.font = font;
  const capital = measuringContext.measureText("H");
  if (!capital.fontBoundingBoxAscent || !capital.actualBoundingBoxAscent) return null;
  const metrics = { ascent: capital.fontBoundingBoxAscent, cap: capital.actualBoundingBoxAscent };
  // A face still loading measures as its fallback: only a settled one is remembered.
  if (typeof document.fonts === "undefined" || document.fonts.status === "loaded")
    faceMetrics.set(font, metrics);
  return metrics;
}

/**
 * The middle of the capitals of `root`'s first line that is laid out inside it, in viewport px; null
 * when none is. With `scrolled` (the text a streaming window moves by a transform) the line is the
 * window's top one wherever the text has scrolled, so the dot holds still while the words pass it.
 * The glyphs stand on the baseline snapped to the device pixel grid, so the middle is taken from there.
 */
function lineMiddle(root: HTMLElement, skip: HTMLElement, scrolled?: HTMLElement): number | null {
  const bounds = root.getBoundingClientRect();
  // How far the window's text is moved up: its first line, put back by that much, stands at the top.
  const shift = scrolled ? bounds.top - scrolled.getBoundingClientRect().top : 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let chosen: { line: DOMRect; parent: Element } | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (skip.contains(node) || !node.textContent?.trim() || !node.parentElement) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const line = (
      typeof range.getClientRects === "function" ? [...range.getClientRects()] : []
    ).find(
      (rect) =>
        rect.width > 0 &&
        rect.height > 0 &&
        rect.top + shift >= bounds.top - 0.5 &&
        rect.bottom + shift <= bounds.bottom + 0.5
    );
    if (!line) continue;
    chosen = { line, parent: node.parentElement };
    break;
  }
  if (!chosen) return null;
  const top = chosen.line.top + shift;
  const face = metricsOf(getComputedStyle(chosen.parent));
  if (!face) return top + chosen.line.height / 2;
  const scale = window.devicePixelRatio || 1;
  return Math.round((top + face.ascent) * scale) / scale - face.cap / 2;
}

/**
 * Puts `dot` level with the middle of `beat`'s first line, its top on the pixel grid, and tells the
 * column the mark moved. A thought's line is text: the middle of its capitals; in its live window the
 * window's top line. A row of calls leads with a glyph taller than its words: the middle of the row,
 * where both are centred.
 */
export function useBeatDot(
  beat: RefObject<HTMLElement | null>,
  dot: RefObject<HTMLElement | null>,
  /** The beat's thought shows in its live window, which scrolls its text under a still top line. */
  inWindow = false
): void {
  const changed = useContext(RailMarksChanged);
  const place = useEffectEvent(() => {
    const box = beat.current;
    const mark = dot.current;
    if (!box || !mark) return;
    const row = box
      .querySelector(
        ':scope > [data-role="beat-dot"] + [data-role="rail-chips"] [data-role="rail-chip"]'
      )
      ?.getBoundingClientRect();
    const liveWindow = inWindow
      ? box.querySelector<HTMLElement>('[data-role="beat-thought"] [data-role="thinking-body"]')
      : null;
    const scrolled = liveWindow?.firstElementChild;
    const middle =
      row && row.height > 0
        ? row.top + row.height / 2
        : liveWindow && scrolled instanceof HTMLElement
          ? (lineMiddle(liveWindow, mark, scrolled) ?? lineMiddle(box, mark))
          : lineMiddle(box, mark);
    if (middle !== null) {
      const top = box.getBoundingClientRect().top;
      const scale = window.devicePixelRatio || 1;
      mark.style.top = `${pixelAligned(middle - mark.offsetHeight / 2, scale) - top}px`;
    }
    changed?.();
  });
  useLayoutEffect(() => place());
  // Text that settles after the beat rendered moves its first line: a whole markdown thought grows the
  // beat, a face that finishes loading changes the baseline without resizing anything.
  useLayoutEffect(() => {
    const box = beat.current;
    if (!box) return;
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => place());
    observer?.observe(box);
    const fonts = typeof document.fonts === "undefined" ? null : document.fonts;
    const loaded = (): void => place();
    fonts?.addEventListener("loadingdone", loaded);
    return () => {
      observer?.disconnect();
      fonts?.removeEventListener("loadingdone", loaded);
    };
  }, [beat]);
}

function sameSegments(a: readonly RailSegment[], b: readonly RailSegment[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (piece, index) =>
        piece.top === b[index]?.top &&
        piece.bottom === b[index]?.bottom &&
        piece.runsOut === b[index]?.runsOut
    )
  );
}

/** The beats' column: one step in from the hairline that runs down from the header glyph's centre. */
export function RailColumn({
  color,
  children
}: {
  color: string;
  children: ReactNode;
}): JSX.Element {
  const column = useRef<HTMLDivElement>(null);
  const [segments, setSegments] = useState<RailSegment[]>([]);
  const measure = useCallback(() => {
    const box = column.current;
    if (!box) return;
    const frame = box.getBoundingClientRect();
    const marks = [...box.querySelectorAll<HTMLElement>("[data-rail-mark]")]
      .filter((mark) => mark.closest('[data-role="turn-group-rows"]') === box)
      .map((mark) => {
        const rect = mark.getBoundingClientRect();
        return { center: rect.top + rect.height / 2 - frame.top, radius: rect.height / 2 };
      });
    const next = hairlineSegments(marks, frame.height);
    setSegments((shown) => (sameSegments(shown, next) ? shown : next));
  }, []);
  useLayoutEffect(() => {
    const box = column.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [measure]);
  return (
    <RailMarksChanged.Provider value={measure}>
      <div
        ref={column}
        data-role="turn-group-rows"
        style={{
          position: "relative",
          marginInlineStart:
            turnActivityMetrics.disclosureWidth + turnActivityMetrics.columnWidth / 2,
          // The hairline is one pixel wide at the column's start; the beats keep their step from it.
          paddingInlineStart: RAIL_PAD + 1
        }}
      >
        {segments.map((piece) => (
          <span
            key={`${piece.top}:${piece.bottom}`}
            aria-hidden="true"
            data-role="rail-line"
            style={{
              position: "absolute",
              insetInlineStart: 0,
              top: piece.top,
              height: piece.bottom - piece.top,
              width: 1,
              borderRadius: radii.pill,
              // The piece that runs out below the last beat fades instead of stopping hard.
              background: piece.runsOut
                ? `linear-gradient(to bottom, ${color} calc(100% - ${RAIL_FADE_LENGTH}px), transparent)`
                : color
            }}
          />
        ))}
        {children}
      </div>
    </RailMarksChanged.Provider>
  );
}
