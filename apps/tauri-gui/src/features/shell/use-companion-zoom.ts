/**
 * Cmd/Ctrl + `+` `−` `0` `9` for a page pane (the Design preview, the Canvas)
 * while focus rests on the pane's own chrome. A key typed into the page goes
 * through the page agent (`zoomKey`), whose table `zoomKeyOf` is the same one
 * read here, so both ways of arriving mean the same step. A field keeps its
 * keys, and so does a pane the focus is not in.
 */

import { useEffect, useRef, type RefObject } from "react";
import { zoomKeyOf, type DesignPreviewZoomKey } from "@mokun/runtime/design-preview-agent";
import { isEditableTarget } from "./use-companion-escape.js";

interface ZoomPane {
  pane: RefObject<HTMLElement | null>;
  zoom: () => ((key: DesignPreviewZoomKey) => void) | undefined;
}

const zoomPanes = new Set<ZoomPane>();

function paneAt(target: EventTarget | null): ZoomPane | null {
  if (!(target instanceof Node) || isEditableTarget(target)) return null;
  for (const entry of zoomPanes) if (entry.pane.current?.contains(target) === true) return entry;
  return null;
}

/** True while `target` rests on a zoomable pane's chrome: the pane's own key handler answers there. */
export function companionZoomOwns(target: EventTarget | null): boolean {
  return paneAt(target) !== null;
}

/** The menu's way into the same zoom: the focused pane takes the step; false when none does (the chat text then does). */
export function zoomFocusedCompanionPane(key: DesignPreviewZoomKey): boolean {
  const handler = paneAt(document.activeElement)?.zoom();
  if (!handler) return false;
  handler(key);
  return true;
}

export function useCompanionZoom(
  paneRef: RefObject<HTMLElement | null>,
  onZoomKey: ((key: DesignPreviewZoomKey) => void) | undefined
): void {
  const latest = useRef(onZoomKey);
  latest.current = onZoomKey;
  useEffect(() => {
    const entry: ZoomPane = { pane: paneRef, zoom: () => latest.current };
    zoomPanes.add(entry);
    return () => {
      zoomPanes.delete(entry);
    };
  }, [paneRef]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing || !latest.current) return;
      const key = zoomKeyOf(event);
      if (!key || document.querySelector('[aria-modal="true"]')) return;
      const target = event.target;
      if (!(target instanceof Node) || paneRef.current?.contains(target) !== true) return;
      if (isEditableTarget(target)) return;
      event.preventDefault();
      latest.current(key);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [paneRef]);
}
