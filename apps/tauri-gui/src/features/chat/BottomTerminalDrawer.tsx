/**
 * Resizable bottom terminal drawer shell — Swift `BottomTerminalPanel`
 * frame + `resizeHandle`, floated as a paper shell card (`shellCardStyle`
 * "paper", `ShellCardMetrics` insets) like the editor card: a 10 pt drag strip
 * with a 32×3 grip (borderSoft 0.75) at the card's top, up/down resize
 * cursor, height clamped to [120, 30 % of the chat column ≤ 600] and
 * persisted on release.
 * The terminal body itself (tabs, transcript, command row) is `children`.
 *
 * ChatView owns the persisted height through `useBottomTerminalHeight`; the
 * drawer only holds the transient drag proposal (Swift `dragHeight`).
 */

import type { JSX, KeyboardEvent, PointerEvent, ReactNode, RefObject } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { paletteFor, withAlpha, type ThemeMode, motion, radii } from "../../ui/theme/tokens.js";
import { SHELL_CARD, shellCardStyle } from "../shell/MainShell.js";
import {
  clampTerminalHeight,
  dragTerminalHeight,
  readStoredTerminalHeight,
  terminalMaximumHeight,
  writeStoredTerminalHeight
} from "./bottom-terminal-height.js";
import { uiText } from "../../i18n/ui-text.js";

const HANDLE_HEIGHT = 10;
const KEYBOARD_STEP = 16;

export interface BottomTerminalHeight {
  /** Persisted height (may exceed the current maximum; clamped on paint). */
  stored: number;
  maximum: number;
  commit: (height: number) => void;
}

/** Tracks the chat column height and the persisted drawer height. */
export function useBottomTerminalHeight(
  columnRef: RefObject<HTMLElement | null>
): BottomTerminalHeight {
  const [stored, setStored] = useState(readStoredTerminalHeight);
  const [available, setAvailable] = useState(() =>
    typeof window === "undefined" ? 0 : window.innerHeight
  );
  useEffect(() => {
    const el = columnRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setAvailable(el.clientHeight));
    observer.observe(el);
    setAvailable(el.clientHeight);
    return () => observer.disconnect();
  }, [columnRef]);
  const commit = useCallback((height: number) => {
    setStored(height);
    writeStoredTerminalHeight(height);
  }, []);
  return { stored, maximum: terminalMaximumHeight(available), commit };
}

export function BottomTerminalDrawer({
  mode,
  size,
  open,
  children
}: {
  mode: ThemeMode;
  size: BottomTerminalHeight;
  /** Once opened, a closed drawer stays mounted (hidden): its shells keep running. */
  open: boolean;
  children: ReactNode;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  const [openedOnce, setOpenedOnce] = useState(open);
  useEffect(() => {
    if (open) setOpenedOnce(true);
  }, [open]);
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const dragStart = useRef<{ y: number; pointerId: number } | null>(null);
  const height = dragHeight ?? clampTerminalHeight(size.stored, size.maximum);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragStart.current = { y: event.clientY, pointerId: event.pointerId };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const start = dragStart.current;
    if (!start || start.pointerId !== event.pointerId) return;
    setDragHeight(dragTerminalHeight(size.stored, event.clientY - start.y, size.maximum));
  };
  const endDrag = (event: PointerEvent<HTMLDivElement>): void => {
    const start = dragStart.current;
    if (!start || start.pointerId !== event.pointerId) return;
    dragStart.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (dragHeight !== null) size.commit(dragHeight);
    setDragHeight(null);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const delta =
      event.key === "ArrowUp" ? KEYBOARD_STEP : event.key === "ArrowDown" ? -KEYBOARD_STEP : 0;
    if (delta === 0) return;
    event.preventDefault();
    size.commit(clampTerminalHeight(height + delta, size.maximum));
  };

  if (!open && !openedOnce) return null;
  return (
    <div
      aria-label={uiText("chat.terminal.drawer")}
      hidden={!open}
      style={{
        height,
        flexShrink: 0,
        display: open ? "flex" : "none",
        flexDirection: "column",
        minHeight: 0,
        boxSizing: "border-box",
        padding: `0 ${SHELL_CARD.inset}px ${SHELL_CARD.inset}px`
      }}
    >
      <div style={{ ...shellCardStyle(mode, "paper"), display: "flex", flexDirection: "column" }}>
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label={uiText("chat.terminal.resize")}
          aria-valuemin={Math.min(120, Math.round(size.maximum))}
          aria-valuemax={Math.round(size.maximum)}
          aria-valuenow={Math.round(height)}
          tabIndex={0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={onKeyDown}
          style={{
            height: HANDLE_HEIGHT,
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "ns-resize",
            touchAction: "none"
          }}
        >
          <span
            aria-hidden="true"
            style={{
              width: 32,
              height: 3,
              borderRadius: radii.tick,
              background: withAlpha(palette.borderSoft, dragHeight !== null ? 0.95 : 0.75),
              transition: `background ${motion.quick}`
            }}
          />
        </div>
        <div style={{ flex: 1, minHeight: 0 }}>{children}</div>
      </div>
    </div>
  );
}
