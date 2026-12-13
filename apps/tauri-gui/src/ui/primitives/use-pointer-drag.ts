/**
 * A drag inside the page that follows the pointer: reordering rows, moving a
 * row onto another. The main window keeps the native file drop, which on
 * Windows takes every HTML5 drag before the page sees it, so a `draggable`
 * row never moves there. A press becomes a drag once it travels; until then
 * it is the row's click. Targets are marked with a data attribute and found
 * under the pointer (`markedUnder`).
 */

import {
  useCallback,
  useEffect,
  useRef,
  type HTMLAttributes,
  type PointerEvent as Press
} from "react";

/**
 * How far a press travels before it moves the row instead of clicking it: past a hand's jitter on a click,
 * short enough that a drag answers at once.
 * @provenance design
 */
const DRAG_THRESHOLD_PX = 5;

export interface PointerDragHandlers<T> {
  /** The press travelled: `held` is dragged from now on. */
  onStart?: (held: T) => void;
  onMove: (held: T, event: PointerEvent) => void;
  /** Released while dragged. `onEnd` has run. */
  onDrop: (held: T, event: PointerEvent) => void;
  /** The drag is over: dropped, let go with Escape, or cancelled. */
  onEnd: () => void;
}

/** The marked element under the pointer, the value it carries and its box. */
export function markedUnder(
  event: PointerEvent,
  attribute: string
): { value: string; box: DOMRect } | null {
  const hit =
    typeof document.elementFromPoint === "function"
      ? document.elementFromPoint(event.clientX, event.clientY)
      : null;
  const under = hit ?? (event.target instanceof Element ? event.target : null);
  const marked = under?.closest(`[${attribute}]`);
  const value = marked?.getAttribute(attribute);
  return marked && value !== null && value !== undefined
    ? { value, box: marked.getBoundingClientRect() }
    : null;
}

/** The release of a drag ends on a row: that row must not read it as its click. The next press is a click again. */
function swallowReleaseClick(): void {
  const swallow = (event: MouseEvent): void => {
    event.stopPropagation();
    event.preventDefault();
    stop();
  };
  const stop = (): void => {
    window.removeEventListener("click", swallow, { capture: true });
    window.removeEventListener("pointerdown", stop, { capture: true });
  };
  window.addEventListener("click", swallow, { capture: true });
  window.addEventListener("pointerdown", stop, { capture: true });
  window.setTimeout(stop, 0);
}

/** `press(held)` goes on a row that can be dragged; `handlers` follow the drag it starts. */
export function usePointerDrag<T>(
  handlers: PointerDragHandlers<T>
): (held: T) => HTMLAttributes<HTMLElement> {
  const latest = useRef(handlers);
  latest.current = handlers;
  const current = useRef<{ held: T; x: number; y: number; active: boolean } | null>(null);
  const stopListening = useRef<(() => void) | null>(null);

  const end = useCallback((): void => {
    stopListening.current?.();
    stopListening.current = null;
    const wasActive = current.current?.active === true;
    current.current = null;
    if (!wasActive) return;
    document.body.style.userSelect = "";
    latest.current.onEnd();
  }, []);
  useEffect(() => end, [end]);

  return useCallback(
    (held: T): HTMLAttributes<HTMLElement> => ({
      onPointerDown: (down: Press<HTMLElement>) => {
        if (down.button !== 0 || !down.isPrimary) return;
        end();
        const press = { held, x: down.clientX, y: down.clientY, active: false };
        current.current = press;
        const move = (event: PointerEvent): void => {
          if (!press.active) {
            const travelled = Math.hypot(event.clientX - press.x, event.clientY - press.y);
            if (travelled < DRAG_THRESHOLD_PX) return;
            press.active = true;
            document.body.style.userSelect = "none";
            latest.current.onStart?.(held);
          }
          latest.current.onMove(held, event);
        };
        const release = (event: PointerEvent): void => {
          const dropped = press.active;
          end();
          if (!dropped) return;
          swallowReleaseClick();
          latest.current.onDrop(held, event);
        };
        const escape = (key: KeyboardEvent): void => {
          if (key.key === "Escape") end();
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", release);
        window.addEventListener("pointercancel", end);
        window.addEventListener("keydown", escape);
        stopListening.current = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", release);
          window.removeEventListener("pointercancel", end);
          window.removeEventListener("keydown", escape);
        };
      }
    }),
    [end]
  );
}
