/**
 * Where the import drop zone hears the OS file drop: the window event of
 * `chat-drop-bridge.ts` carries hover and drop positions in physical pixels,
 * so the zone is hit-tested here. The dropped paths never reach the renderer
 * (`import_assistants.rs` keeps them for `previewImportFromDrop`).
 */

import { subscribeNativeChatDrop, type NativeChatDrop } from "./chat-drop-bridge.js";

/** The zone's rectangle in CSS pixels, or null while it is not on screen. */
export type DropZoneRect = () => Pick<DOMRect, "left" | "right" | "top" | "bottom"> | null;

/** Whether a drop event's position (physical pixels) lies in the zone. */
export function dropInZone(
  event: Extract<NativeChatDrop, { x: number }>,
  zone: DropZoneRect,
  pixelRatio: number
): boolean {
  const rect = zone();
  if (!rect || pixelRatio <= 0) return false;
  const x = event.x / pixelRatio;
  const y = event.y / pixelRatio;
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

/** Listens until the returned stop function runs; `over` follows the pointer, `dropped` fires on a drop in the zone. */
export function watchImportDrop(
  zone: DropZoneRect,
  events: { over: (on: boolean) => void; dropped: () => void }
): () => void {
  let stopped = false;
  let unlisten: (() => void) | null = null;
  void subscribeNativeChatDrop((event) => {
    if (event.phase === "leave") {
      events.over(false);
      return;
    }
    const inside = dropInZone(event, zone, window.devicePixelRatio);
    events.over(event.phase === "hover" && inside);
    if (event.phase === "drop" && inside) events.dropped();
  })
    .then((stop) => {
      if (stopped) stop();
      else unlisten = stop;
    })
    .catch(() => undefined);
  return () => {
    stopped = true;
    unlisten?.();
  };
}
