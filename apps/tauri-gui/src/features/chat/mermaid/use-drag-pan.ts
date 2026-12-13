/** Mouse drag-to-pan for a scroll container (touch and trackpads scroll natively). */

import type { PointerEvent as ReactPointerEvent, RefObject } from "react";
import { useRef, useState } from "react";
import type { Point } from "./diagram-layout.js";

export interface DragPan {
  dragging: boolean;
  handlers: {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
    onPointerUp: () => void;
    onPointerCancel: () => void;
  };
}

export function useDragPan(
  ref: RefObject<HTMLElement | null>,
  options: { enabled: boolean; vertical: boolean }
): DragPan {
  const start = useRef<{ pointer: Point; scroll: Point } | null>(null);
  const [dragging, setDragging] = useState(false);
  const end = (): void => {
    start.current = null;
    setDragging(false);
  };
  return {
    dragging,
    handlers: {
      onPointerDown: (event) => {
        const el = ref.current;
        if (!el || !options.enabled || event.pointerType !== "mouse" || event.button !== 0) return;
        start.current = {
          pointer: { x: event.clientX, y: event.clientY },
          scroll: { x: el.scrollLeft, y: el.scrollTop }
        };
        el.setPointerCapture(event.pointerId);
        setDragging(true);
      },
      onPointerMove: (event) => {
        const el = ref.current;
        const from = start.current;
        if (!el || !from) return;
        el.scrollLeft = from.scroll.x - (event.clientX - from.pointer.x);
        if (options.vertical) el.scrollTop = from.scroll.y - (event.clientY - from.pointer.y);
      },
      onPointerUp: end,
      onPointerCancel: end
    }
  };
}
