/**
 * The drawing area of an inline diagram: sized from the viewBox with real
 * pixel dimensions, panning sideways (drag, trackpad swipe, shift+wheel) once
 * the legibility floor applies, clipped to a share of the chat viewport with
 * "Show all". Only the horizontal axis scrolls, so a vertical wheel always
 * reaches the chat.
 */

import type { JSX } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import {
  fontStacks,
  motion,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  sizeStyle
} from "../../../ui/theme/tokens.js";
import { uiText } from "../../../i18n/ui-text.js";
import {
  edgeFades,
  inlineHeight,
  inlineHeightCap,
  inlineScale,
  type EdgeFades
} from "./diagram-layout.js";
import type { RenderedDiagram } from "./diagram-renderer.js";
import { DiagramSvgHost } from "./DiagramSvgHost.js";
import { useDragPan } from "./use-drag-pan.js";

/** Inset of the drawing inside the block. @provenance design */
const PAD_X = 12;
/** @provenance design */
const PAD_Y = 12;
/** Soft edge over hidden sideways content. @provenance design */
const FADE_WIDTH = 32;
/** Soft edge under a clipped diagram. @provenance design */
const FADE_HEIGHT = 56;

export interface DiagramCanvasProps {
  mode: ThemeMode;
  diagram: RenderedDiagram;
  frameWidth: number | null;
  chatHeight: number | null;
  expanded: boolean;
  onToggleExpanded: () => void;
}

export function DiagramCanvas({
  mode,
  diagram,
  frameWidth,
  chatHeight,
  expanded,
  onToggleExpanded
}: DiagramCanvasProps): JSX.Element {
  const palette = paletteFor(mode);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [fades, setFades] = useState<EdgeFades>({ start: false, end: false });

  const available = frameWidth === null ? null : frameWidth - 2 * PAD_X;
  const { scale, pans } = inlineScale(diagram.size.width, available);
  const pan = useDragPan(scrollerRef, { enabled: pans, vertical: false });
  const drawnWidth = diagram.size.width * scale;
  const drawnHeight = diagram.size.height * scale;
  const { height, clippable, clipped } = inlineHeight(
    drawnHeight + 2 * PAD_Y,
    inlineHeightCap(chatHeight),
    expanded
  );

  const syncFades = (): void => {
    const el = scrollerRef.current;
    if (!el) return;
    const next = pans
      ? edgeFades(el.scrollLeft, el.clientWidth, el.scrollWidth)
      : { start: false, end: false };
    setFades((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
  };
  useLayoutEffect(syncFades);

  const fade = (side: "start" | "end"): JSX.Element => (
    <div
      aria-hidden="true"
      style={{
        position: "absolute",
        top: 0,
        bottom: 0,
        [side === "start" ? "left" : "right"]: 0,
        width: FADE_WIDTH,
        pointerEvents: "none",
        background: `linear-gradient(${side === "start" ? "to right" : "to left"}, ${palette.panelBackground}, ${withAlpha(palette.panelBackground, 0)})`
      }}
    />
  );

  return (
    <div style={{ position: "relative" }}>
      <div
        ref={scrollerRef}
        role="group"
        aria-label={uiText("chat.diagram.label")}
        tabIndex={pans ? 0 : undefined}
        onScroll={syncFades}
        {...pan.handlers}
        style={{
          // Sideways only: a vertical wheel falls through to the chat scroller.
          overflowX: pans ? "auto" : "hidden",
          overflowY: "hidden",
          direction: "ltr",
          scrollbarWidth: "none",
          boxSizing: "border-box",
          height,
          padding: `${PAD_Y}px ${PAD_X}px`,
          cursor: pans ? (pan.dragging ? "grabbing" : "grab") : undefined,
          userSelect: pan.dragging ? "none" : undefined
        }}
      >
        <DiagramSvgHost
          svg={diagram.svg}
          width={drawnWidth}
          height={drawnHeight}
          style={{ margin: "0 auto" }}
        />
      </div>
      {fades.start ? fade("start") : null}
      {fades.end ? fade("end") : null}
      {clipped ? (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            insetInline: 0,
            bottom: 0,
            height: FADE_HEIGHT,
            pointerEvents: "none",
            background: `linear-gradient(to top, ${palette.panelBackground}, ${withAlpha(palette.panelBackground, 0)})`
          }}
        />
      ) : null}
      {clippable ? (
        <button
          type="button"
          onClick={onToggleExpanded}
          aria-expanded={expanded}
          style={{
            position: expanded ? "static" : "absolute",
            insetInline: expanded ? undefined : 0,
            bottom: expanded ? undefined : 8,
            margin: expanded ? "0 auto 8px" : "0 auto",
            display: "block",
            width: "fit-content",
            padding: "4px 12px",
            borderRadius: radii.control,
            fontFamily: fontStacks.chrome,
            ...sizeStyle("caption", "semibold"),
            color: palette.inkSecondary,
            background: withAlpha(palette.chromeRaised, 0.96),
            border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
            transition: `opacity ${motion.quick}`
          }}
        >
          {expanded ? uiText("chat.diagram.showLess") : uiText("chat.diagram.showAll")}
        </button>
      ) : null}
    </div>
  );
}
