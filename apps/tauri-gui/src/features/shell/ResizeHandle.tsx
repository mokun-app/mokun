/**
 * Column resize handle — the one drag affordance for the sidebar, inspector
 * and chat companion edges (Swift `ChatCanvasResizeHandle` family). An
 * invisible `SHELL_METRICS.resizeHandleHitWidth` strip with a col-resize
 * cursor; hover, focus or drag reveals a 1 px accent line (`.cx-resize-handle`).
 *
 * While dragging, the live width is written (one write per animation frame)
 * to the CSS variable `previewVar` on the nearest `data-resize-scope`
 * ancestor — React state is untouched, so nothing re-renders at pointer rate.
 * The settled width lands once in `onCommit` (drag end, a key press, or
 * double-click → `null` = default), so owners persist only settled values.
 * Escape during a drag restores the start width. Arrow keys step 8 px (Shift:
 * 32 px); Home/End jump to the bounds. Clamping is the caller's range.
 */

import { layers } from "../../ui/theme/tokens.js";
import type { CSSProperties, JSX, KeyboardEvent, PointerEvent } from "react";
import { useEffect, useRef, useState } from "react";
import { SHELL_METRICS } from "../../application/derived/shell-layout.js";
import { uiText } from "../../i18n/ui-text.js";
import { createFrameCoalescer, type FrameCoalescer } from "../../ui/primitives/frame-coalescer.js";
import { RESIZE_SCOPE_ATTRIBUTE, pxValue } from "./column-vars.js";

export interface ResizeHandleProps {
  /** Accessible name, e.g. "Resize sidebar". */
  label: string;
  value: number;
  min: number;
  max: number;
  /** +1 when dragging right grows the column (a left column's trailing edge). */
  grow: 1 | -1;
  /** CSS variable the scope owner sizes the column with; moved live during a drag. */
  previewVar?: string | undefined;
  /** Settled width; `null` resets to the default (double-click). */
  onCommit: (width: number | null) => void;
  /** Absolute placement supplied by the owner (centered on the edge). */
  style?: CSSProperties;
}

const KEY_STEP = 8;
const KEY_STEP_LARGE = 32;

/** Drag math: start width plus the signed pointer travel, clamped. */
export function resizedWidth(
  start: number,
  delta: number,
  grow: 1 | -1,
  min: number,
  max: number
): number {
  const upper = Math.max(min, max);
  return Math.min(Math.max(start + grow * delta, min), upper);
}

interface Drag {
  startX: number;
  startValue: number;
  last: number;
  preview: FrameCoalescer<number> | null;
  /** Writes the width variable; the one place a drag touches the DOM. */
  write: ((width: number) => void) | null;
}

function startDrag(
  el: HTMLElement,
  previewVar: string | undefined,
  startX: number,
  value: number
): Drag {
  const scope = previewVar ? el.closest<HTMLElement>(`[${RESIZE_SCOPE_ATTRIBUTE}]`) : null;
  const write =
    scope && previewVar
      ? (width: number) => scope.style.setProperty(previewVar, pxValue(width))
      : null;
  return {
    startX,
    startValue: value,
    last: value,
    write,
    preview: write ? createFrameCoalescer(write) : null
  };
}

export function ResizeHandle({
  label,
  value,
  min,
  max,
  grow,
  previewVar,
  onCommit,
  style
}: ResizeHandleProps): JSX.Element {
  const drag = useRef<Drag | null>(null);
  const [dragging, setDragging] = useState(false);
  const stopEscape = useRef<(() => void) | null>(null);

  /** Settle the drag: the DOM gets the final (or, cancelled, the start) width, React is told once. */
  const endDrag = (commit: boolean): void => {
    const current = drag.current;
    drag.current = null;
    stopEscape.current?.();
    setDragging(false);
    if (typeof document !== "undefined") delete document.body.dataset.resizing;
    if (!current) return;
    const settled = commit ? current.last : current.startValue;
    current.preview?.cancel();
    current.write?.(settled);
    if (settled !== current.startValue) onCommit(settled);
  };
  useEffect(() => () => stopEscape.current?.(), []);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    drag.current = startDrag(event.currentTarget, previewVar, event.clientX, value);
    setDragging(true);
    const onEscape = (key: globalThis.KeyboardEvent): void => {
      if (key.key !== "Escape") return;
      key.stopPropagation();
      endDrag(false);
    };
    document.addEventListener("keydown", onEscape, true);
    stopEscape.current = () => {
      document.removeEventListener("keydown", onEscape, true);
      stopEscape.current = null;
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    if (typeof document !== "undefined") document.body.dataset.resizing = "true";
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const current = drag.current;
    if (!current) return;
    const next = resizedWidth(current.startValue, event.clientX - current.startX, grow, min, max);
    if (next === current.last) return;
    current.last = next;
    current.preview?.push(next);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    let next: number | null = null;
    const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
    if (event.key === "ArrowRight") next = resizedWidth(value, step, grow, min, max);
    else if (event.key === "ArrowLeft") next = resizedWidth(value, -step, grow, min, max);
    else if (event.key === "Home") next = min;
    else if (event.key === "End") next = Math.max(min, max);
    if (next === null) return;
    event.preventDefault();
    onCommit(next);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={Math.round(min)}
      aria-valuemax={Math.round(Math.max(min, max))}
      aria-valuenow={Math.round(value)}
      title={uiText("shell.panels.resizeHelp", { label })}
      tabIndex={0}
      className="cx-resize-handle"
      data-dragging={dragging ? "true" : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => endDrag(true)}
      onPointerCancel={() => endDrag(true)}
      onLostPointerCapture={() => {
        if (drag.current) endDrag(true);
      }}
      onDoubleClick={() => onCommit(null)}
      onKeyDown={onKeyDown}
      style={{
        position: "absolute",
        top: 0,
        bottom: 0,
        width: SHELL_METRICS.resizeHandleHitWidth,
        zIndex: layers.sticky,
        ...style
      }}
    />
  );
}
