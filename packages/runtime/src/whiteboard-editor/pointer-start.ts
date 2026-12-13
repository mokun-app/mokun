/**
 * What a pointer press starts: a selection drag (move / marquee / label slide)
 * or the active tool's interaction (insert, pen, connector, comment pin). The
 * result is the drag or gesture the controller takes over; `pointer.ts` routes.
 */

import { selectionUnits, unlockedIds } from "./commands-arrange.js";
import type { Gesture, GestureEnv } from "./gesture.js";
import { LabelGesture } from "./gesture-connector.js";
import { EraseGesture, PenGesture } from "./gesture-pen.js";
import { hitTest, labelAt, selectionRect, type Point } from "./hit-test.js";
import type { Drag } from "./pointer-drag.js";
import { linkTarget } from "./pointer-link.js";
import { snapPointToGrid } from "./snap.js";

/** The interaction a press began; neither when the press only changed the selection. */
export interface Started {
  drag?: Drag;
  gesture?: Gesture;
}

type Hit = ReturnType<typeof hitTest>;

/**
 * A link on the board opens with ⌘-click — or a plain click while
 * presenting or viewing only (Miro). Everywhere else a link is just text.
 */
export function openLinkAt(env: GestureEnv, event: PointerEvent): boolean {
  const anchor = event
    .composedPath()
    .find((node): node is HTMLAnchorElement => node instanceof HTMLAnchorElement);
  const state = env.context.store.state;
  if (
    !anchor ||
    event.button !== 0 ||
    !(event.metaKey || state.readOnly || state.presenting !== undefined)
  )
    return false;
  const href = anchor.getAttribute("href") ?? "";
  if (!/^https:\/\//i.test(href)) return false;
  event.preventDefault();
  env.actions.board.openLink(href);
  return true;
}

/** A press with the select tool. */
export function startSelect(env: GestureEnv, event: PointerEvent, point: Point, hit: Hit): Started {
  const state = env.context.store.state;
  const selection = state.selection;
  // A connector label: select its line and slide the label along it.
  const label = labelAt(state.spec, point, state.camera.zoom);
  if (label) {
    env.actions.select([label.id]);
    return { gesture: new LabelGesture(env, label.id, label.index) };
  }
  const onLabel =
    hit?.kind === "frame" && point.y < (state.spec.frames.find((f) => f.id === hit.id)?.box.y ?? 0);
  // A line drags too (its free ends move; attached ends stay on their items).
  const movable =
    hit?.kind === "element" ||
    hit?.kind === "connector" ||
    (hit?.kind === "frame" && (onLabel || selection.includes(hit.id)));
  if (hit && movable) {
    if (event.shiftKey) {
      // A group (or mind branch) leaves the selection as the unit it joined as.
      const unit = new Set(selectionUnits(state.spec, [hit.id]));
      env.actions.select(
        selection.includes(hit.id)
          ? selection.filter((id) => !unit.has(id))
          : [...selection, hit.id]
      );
      return {};
    }
    if (!selection.includes(hit.id)) env.actions.select([hit.id]);
    // Groups and mind-map branches move as one; locked items stay.
    const ids = unlockedIds(
      state.spec,
      selectionUnits(state.spec, env.context.store.state.selection, { branches: true })
    );
    return ids.length > 0
      ? { drag: { kind: "move", ids, start: point, moved: false, dx: 0, dy: 0, copied: false } }
      : {};
  }
  return {
    drag: {
      kind: "marquee",
      start: point,
      additive: event.shiftKey ? selection : [],
      clickTarget: hit?.kind === "frame" ? hit.id : undefined
    }
  };
}

/** A press with any tool but select and pan. */
export function startTool(env: GestureEnv, event: PointerEvent, point: Point, hit: Hit): Started {
  const state = env.context.store.state;
  switch (state.tool) {
    case "select":
      return startSelect(env, event, point, hit);
    case "text":
    case "sticky":
    case "shape":
    case "frame":
    case "table":
    case "card":
    case "emoji":
      return {
        drag: {
          kind: "insert",
          tool: state.tool,
          start: state.gridSnap ? snapPointToGrid(point) : point,
          current: point
        }
      };
    case "mindmap":
      env.actions.board.mindRoot(point);
      return {};
    case "draw":
      return {
        gesture:
          state.penMode === "eraser"
            ? new EraseGesture(env, point)
            : new PenGesture(env, point, state.penMode === "highlighter")
      };
    case "connector": {
      // Miro/Mural line tool: start on an item (attached) or anywhere (a free end).
      const source =
        event.metaKey || event.ctrlKey
          ? undefined
          : linkTarget(state.spec, point, state.camera.zoom);
      return {
        drag: {
          kind: "link",
          from: source?.id ?? point,
          fromSide: source?.side,
          viaDot: false,
          start: point,
          moved: false,
          target: undefined,
          end: point
        }
      };
    }
    case "comment":
      pinComment(env, point, hit);
      return {};
    default:
      return {};
  }
}

function pinComment(env: GestureEnv, point: Point, hit: Hit): void {
  const spec = env.context.store.state.spec;
  if (hit?.kind === "element" || hit?.kind === "frame") {
    const rect = selectionRect(spec, hit.id)!;
    const fx = rect.width ? (point.x - rect.x) / rect.width : 1;
    const fy = rect.height ? (point.y - rect.y) / rect.height : 0;
    env.actions.addCommentAt(
      hit.kind === "element" ? { elementId: hit.id, fx, fy } : { frameId: hit.id, fx, fy }
    );
  } else {
    env.actions.addCommentAt({ x: point.x, y: point.y });
  }
}
