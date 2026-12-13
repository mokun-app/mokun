/**
 * The area picker: a layer over the page where a drag marks a rectangle. The
 * rectangle is reported in page CSS pixels (`browserPanePick` `region`); the
 * page underneath sees none of the gesture.
 */

import { useRef, useState, type JSX, type PointerEvent } from "react";
import { clampedViewportPoint, type FittedImage } from "../../domain/browser-pane.js";
import { dragRect, type PointRect } from "../../domain/browser-pane-pointer.js";
import { paletteFor, withAlpha, type ThemeMode, layers } from "../../ui/theme/tokens.js";

/**
 * Smallest side of a rectangle worth attaching, in page CSS px.
 * @provenance design
 */
const MIN_AREA = 8;

export interface BrowserAreaSelectProps {
  mode: ThemeMode;
  fitted: FittedImage;
  viewport: { width: number; height: number };
  onArea: (area: PointRect) => void;
}

interface Drag {
  from: { x: number; y: number };
  to: { x: number; y: number };
}

export function BrowserAreaSelect({
  mode,
  fitted,
  viewport,
  onArea
}: BrowserAreaSelectProps): JSX.Element {
  const palette = paletteFor(mode);
  const [drag, setDrag] = useState<Drag | null>(null);
  const layer = useRef<HTMLDivElement | null>(null);
  const local = (event: PointerEvent): { x: number; y: number } => {
    const rect = layer.current?.getBoundingClientRect();
    return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
  };
  const finish = (event: PointerEvent): void => {
    event.stopPropagation();
    if (!drag) return;
    setDrag(null);
    const a = clampedViewportPoint(drag.from.x, drag.from.y, fitted, viewport);
    const b = clampedViewportPoint(drag.to.x, drag.to.y, fitted, viewport);
    const area = a && b ? dragRect(a, b, MIN_AREA) : null;
    if (area) onArea(area);
  };
  const box = drag ? dragRect(drag.from, drag.to) : null;
  return (
    <div
      ref={layer}
      data-browser-area=""
      onPointerDown={(event) => {
        event.stopPropagation();
        event.preventDefault();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        const point = local(event);
        setDrag({ from: point, to: point });
      }}
      onPointerMove={(event) => {
        event.stopPropagation();
        if (drag) setDrag({ ...drag, to: local(event) });
      }}
      onPointerUp={finish}
      onPointerCancel={(event) => {
        event.stopPropagation();
        setDrag(null);
      }}
      onWheel={(event) => event.stopPropagation()}
      style={{
        position: "absolute",
        inset: 0,
        zIndex: layers.content,
        cursor: "crosshair",
        touchAction: "none"
      }}
    >
      {box ? (
        <div
          style={{
            position: "absolute",
            left: box.x,
            top: box.y,
            width: box.width,
            height: box.height,
            boxSizing: "border-box",
            border: `2px solid ${palette.accentFill}`,
            background: withAlpha(palette.accent, 0.12),
            pointerEvents: "none"
          }}
        />
      ) : null}
    </div>
  );
}
