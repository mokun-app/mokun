/**
 * The column of an open group's beats and its hairline. Every beat's dot is a mark: it stands on the
 * middle of the beat's first line, measured in the DOM, so it sits level with plain text, markdown,
 * the folded thought and a row of calls alike; the column draws the line only between the marks.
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
import { hairlineSegments, pixelAligned, type RailSegment } from "./rail-hairline.js";

/** Asks the enclosing column to measure its marks again: a beat moved its dot. */
const RailMarksChanged = createContext<(() => void) | null>(null);

/**
 * The vertical middle of the first line of `root`'s text that is laid out inside it, in viewport px;
 * null when none is. A streaming window scrolls its first lines out above its top: those are skipped.
 */
function firstLineMiddle(root: HTMLElement, skip: HTMLElement): number | null {
  const top = root.getBoundingClientRect().top - 0.5;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (skip.contains(node) || !node.textContent?.trim()) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const lines = typeof range.getClientRects === "function" ? [...range.getClientRects()] : [];
    const line = lines.find((rect) => rect.width > 0 && rect.height > 0 && rect.top >= top);
    if (line) return line.top + line.height / 2;
  }
  return null;
}

/**
 * Puts `dot` level with the middle of `beat`'s first line (the middle of its line box, where an icon
 * beside the text is centred too), its top on the pixel grid, and tells the column the mark moved.
 */
export function useBeatDot(
  beat: RefObject<HTMLElement | null>,
  dot: RefObject<HTMLElement | null>
): void {
  const changed = useContext(RailMarksChanged);
  const place = useEffectEvent(() => {
    const box = beat.current;
    const mark = dot.current;
    if (!box || !mark) return;
    const middle = firstLineMiddle(box, mark);
    if (middle !== null) {
      const top = box.getBoundingClientRect().top;
      const scale = window.devicePixelRatio || 1;
      mark.style.top = `${pixelAligned(middle - mark.offsetHeight / 2, scale) - top}px`;
    }
    changed?.();
  });
  useLayoutEffect(() => place());
  // Text that settles after the beat rendered (a whole markdown thought) moves its first line.
  useLayoutEffect(() => {
    const box = beat.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => place());
    observer.observe(box);
    return () => observer.disconnect();
  }, [beat]);
}

function sameSegments(a: readonly RailSegment[], b: readonly RailSegment[]): boolean {
  return (
    a.length === b.length &&
    a.every((piece, index) => piece.top === b[index]?.top && piece.bottom === b[index]?.bottom)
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
              background: color
            }}
          />
        ))}
        {children}
      </div>
    </RailMarksChanged.Provider>
  );
}
