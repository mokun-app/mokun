/**
 * Hooks behind the diagram block: the render state (a cached diagram is
 * returned on the first render, so a remounted block never flashes) and the
 * live height of the chat viewport the block sits in.
 */

import { useEffect, useState, type RefObject } from "react";
import type { ThemeMode } from "../../../ui/theme/tokens.js";
import { cachedDiagram, renderDiagram, type RenderedDiagram } from "./diagram-renderer.js";

export type DiagramState =
  | { status: "pending" }
  | { status: "failed" }
  | { status: "ready"; diagram: RenderedDiagram };

interface Settled {
  code: string;
  mode: ThemeMode;
  result: RenderedDiagram | "failed";
}

export function useDiagram(code: string, mode: ThemeMode): DiagramState {
  const cached = cachedDiagram(code, mode);
  const [settled, setSettled] = useState<Settled | null>(null);
  useEffect(() => {
    if (cachedDiagram(code, mode)) return;
    let live = true;
    renderDiagram(code, mode).then(
      (result) => live && setSettled({ code, mode, result }),
      () => live && setSettled({ code, mode, result: "failed" })
    );
    return () => {
      live = false;
    };
  }, [code, mode]);
  if (cached) return { status: "ready", diagram: cached };
  if (settled && settled.code === code && settled.mode === mode) {
    return settled.result === "failed"
      ? { status: "failed" }
      : { status: "ready", diagram: settled.result };
  }
  return { status: "pending" };
}

function scrollParent(from: HTMLElement | null): HTMLElement | null {
  for (let node = from?.parentElement ?? null; node; node = node.parentElement) {
    const overflowY = getComputedStyle(node).overflowY;
    if (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") return node;
  }
  return null;
}

/**
 * Visible height of the nearest scrolling ancestor (the chat transcript), else
 * the window. `null` until measured or where layout is unavailable.
 */
export function useChatViewportHeight(anchor: RefObject<HTMLElement | null>): number | null {
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    const parent = scrollParent(anchor.current);
    const measure = (): void => {
      const next = parent ? parent.clientHeight : window.innerHeight;
      setHeight(next > 0 ? next : null);
    };
    measure();
    window.addEventListener("resize", measure);
    const observer =
      parent && typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (parent) observer?.observe(parent);
    return () => {
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, [anchor]);
  return height;
}

/** Touch-first devices have no hover, so hover-only chrome stays visible. */
export function useCoarsePointer(): boolean {
  const [coarse, setCoarse] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(hover: none)");
    const update = (): void => setCoarse(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return coarse;
}
