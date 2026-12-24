/**
 * Marks the overlay puts on items: dot-vote badges, emoji reaction chips
 * (click +1, ⌥-click −1), comment pins, search hits, and lock badges.
 */

import { targetBoardRect } from "../whiteboard/whiteboard-geometry.js";
import type { EditorContext } from "./context.js";
import { h, svg } from "./dom.js";
import { iconMarkup } from "./icons.js";
import type { Point } from "./hit-test.js";
import { overlayBox } from "./overlay-draw.js";

export interface MarkCallbacks {
  onPinDown(commentId: string, event: PointerEvent): void;
  onReactionDown(id: string, emoji: string, event: PointerEvent): void;
}

export function drawVotes(context: EditorContext): void {
  const spec = context.store.state.spec;
  for (const [id, count] of Object.entries(spec.votes ?? {})) {
    const rect = targetBoardRect(spec, id);
    if (!rect) continue;
    // Top-left corner: the comment pin owns the top-right one.
    const at = context.toScreen({ x: rect.x, y: rect.y });
    context.layers.overlay.append(
      h("div", {
        class: "wb-vote",
        text: String(count),
        style: { left: `${at.x}px`, top: `${at.y}px` }
      })
    );
  }
}

/** Reaction chips along an item's bottom edge. */
export function drawReactions(context: EditorContext, callbacks: MarkCallbacks): void {
  const spec = context.store.state.spec;
  for (const [id, tallies] of Object.entries(spec.reactions ?? {})) {
    const rect = targetBoardRect(spec, id);
    if (!rect) continue;
    const at = context.toScreen({ x: rect.x, y: rect.y + rect.height });
    const row = h("div", { class: "wb-reactions", style: { left: `${at.x}px`, top: `${at.y}px` } });
    for (const [emoji, count] of Object.entries(tallies)) {
      const chip = h(
        "button",
        {
          class: "wb-reaction",
          attrs: { type: "button" },
          title: "Click to add · ⌥-click to remove"
        },
        h("span", { text: emoji }),
        h("b", { text: String(count) })
      );
      chip.addEventListener("pointerdown", (event) => callbacks.onReactionDown(id, emoji, event));
      row.append(chip);
    }
    context.layers.overlay.append(row);
  }
}

export function drawPins(context: EditorContext, callbacks: MarkCallbacks): void {
  const state = context.store.state;
  const open = (state.spec.comments ?? []).filter((comment) => !comment.resolved);
  open.forEach((comment, index) => {
    const point = commentPoint(context, comment.anchor);
    if (!point) return;
    const pin = h("div", {
      class:
        "wb-pin" +
        (comment.id === state.activeCommentId ? " is-active" : "") +
        (comment.author === "mokun" ? " is-mokun" : "") +
        (comment.excluded || comment.sentAt ? " is-muted" : ""),
      text: String(index + 1),
      title: comment.text || "Comment",
      style: { left: `${point.x}px`, top: `${point.y}px` }
    });
    pin.addEventListener("pointerdown", (event) => callbacks.onPinDown(comment.id, event));
    context.layers.overlay.append(pin);
  });
}

/** Search hits: every match outlined, the focused one strongly. */
export function drawSearchHits(
  context: EditorContext,
  ids: ReadonlyArray<string>,
  current: string | undefined
): void {
  const spec = context.store.state.spec;
  for (const id of ids) {
    const rect = targetBoardRect(spec, id);
    if (rect)
      context.layers.overlay.append(
        overlayBox(`wb-found${id === current ? " is-current" : ""}`, context.screenRect(rect), 5)
      );
  }
}

/** A small lock on locked items in the selection. */
export function drawLockBadge(context: EditorContext, id: string): void {
  const rect = targetBoardRect(context.store.state.spec, id);
  if (!rect) return;
  const at = context.toScreen({ x: rect.x + rect.width, y: rect.y });
  context.layers.overlay.append(
    h(
      "div",
      {
        class: "wb-lock",
        title: "Locked · ⇧⌘L to unlock",
        style: { left: `${at.x}px`, top: `${at.y}px` }
      },
      svg(iconMarkup("lock", 12))
    )
  );
}

/** Viewport-local screen point of a comment anchor (undefined when its target is gone/hidden). */
export function commentPoint(
  context: EditorContext,
  anchor: { elementId?: string; frameId?: string; fx?: number; fy?: number; x?: number; y?: number }
): Point | undefined {
  const spec = context.store.state.spec;
  const target = anchor.elementId ?? anchor.frameId;
  if (target) {
    const rect = targetBoardRect(spec, target);
    if (!rect) return undefined;
    return context.toScreen({
      x: rect.x + (anchor.fx ?? 1) * rect.width,
      y: rect.y + (anchor.fy ?? 0) * rect.height
    });
  }
  if (anchor.x === undefined || anchor.y === undefined) return undefined;
  return context.toScreen({ x: anchor.x, y: anchor.y });
}
