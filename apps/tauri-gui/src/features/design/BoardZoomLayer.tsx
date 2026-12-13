/**
 * The live page over the board. It covers the board's area and stays mounted
 * while the board is open (invisible and inert while the board has the pointer),
 * so a zoom never reloads the page. On entering it waits until the page has
 * painted, with the tile's picture on the board standing in, then grows out of
 * the tile (a clip that opens from the tile's rect, so the page is never
 * stretched); on leaving it falls back into it. With reduced motion it
 * cross-fades instead. The board underneath stays mounted and inert; this
 * layer owns pointer and keys until it is gone.
 */

import { useEffect, useLayoutEffect, useRef, useState, type JSX, type ReactNode } from "react";
import { prefersReducedMotion } from "../../ui/accessibility/prefers-reduced-motion.js";
import { motionDuration, paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import {
  BOARD_REVEAL_WAIT_MS,
  BOARD_ZOOM_MS,
  layerPose,
  type TileRect,
  type ZoomStage
} from "./design-board-zoom.js";

/**
 * The tile's corner radius the clip opens from.
 * @provenance design
 */
const TILE_RADIUS = 8;

/** The clip that shows only `tile`, in the coordinates of the layer at `layer`. */
export function tileClip(
  tile: TileRect,
  layer: { left: number; top: number; width: number; height: number }
): string {
  const top = Math.max(0, tile.y - layer.top);
  const left = Math.max(0, tile.x - layer.left);
  const right = Math.max(0, layer.left + layer.width - (tile.x + tile.width));
  const bottom = Math.max(0, layer.top + layer.height - (tile.y + tile.height));
  return `inset(${top}px ${right}px ${bottom}px ${left}px round ${TILE_RADIUS}px)`;
}

const FULL = "inset(0px 0px 0px 0px round 0px)";

export interface BoardZoomLayerProps {
  mode: ThemeMode;
  stage: ZoomStage;
  from: TileRect | null;
  /** The shown page's own document is on screen (it has painted); until then a zoom waits. */
  painted: boolean;
  /** The animation that `in` or `leaving` asked for has ended. */
  onSettled: () => void;
  children: ReactNode;
}

/** True once a zoom in has waited `BOARD_REVEAL_WAIT_MS` for the page: it grows anyway. */
function useWaitedOut(waiting: boolean): boolean {
  const [waitedOut, setWaitedOut] = useState(false);
  useEffect(() => {
    if (!waiting) {
      setWaitedOut(false);
      return;
    }
    const id = window.setTimeout(() => setWaitedOut(true), BOARD_REVEAL_WAIT_MS);
    return () => window.clearTimeout(id);
  }, [waiting]);
  return waitedOut;
}

export function BoardZoomLayer(props: BoardZoomLayerProps): JSX.Element {
  const { stage, from, onSettled } = props;
  const ref = useRef<HTMLDivElement | null>(null);
  const settled = useRef(onSettled);
  settled.current = onSettled;
  const waitedOut = useWaitedOut(stage === "in" && !props.painted);
  const pose = layerPose(stage, props.painted || waitedOut);

  useLayoutEffect(() => {
    const el = ref.current;
    const done = (): void => settled.current();
    // A page that was never shown has nothing to fall back with.
    if (stage === "leaving" && pose === "hidden") {
      done();
      return;
    }
    if (!el || (pose !== "grow" && pose !== "fall")) return;
    if (typeof el.animate !== "function") {
      done();
      return;
    }
    const fade = prefersReducedMotion() || from === null;
    const rect = el.getBoundingClientRect();
    const tile = from ? tileClip(from, rect) : FULL;
    const frames: Keyframe[] = fade
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [{ clipPath: tile }, { clipPath: FULL }];
    const animation = el.animate(pose === "grow" ? frames : [...frames].reverse(), {
      duration: fade ? motionDuration.standard : BOARD_ZOOM_MS,
      easing: "cubic-bezier(0.2, 0, 0, 1)",
      fill: "both"
    });
    animation.onfinish = done;
    return () => {
      animation.onfinish = null;
      animation.cancel();
    };
  }, [pose, stage, from]);

  // Out and waiting: the frame stays mounted and can take the keyboard (opacity, not visibility), but nothing reaches it.
  const unseen = pose === "hidden" || pose === "waiting";
  return (
    <div
      ref={ref}
      data-board-zoom-layer={stage}
      data-board-zoom-pose={pose}
      inert={pose === "hidden"}
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        minWidth: 0,
        minHeight: 0,
        background: paletteFor(props.mode).windowBackground,
        opacity: unseen ? 0 : undefined,
        pointerEvents: pose === "hidden" ? "none" : undefined
      }}
    >
      {props.children}
    </div>
  );
}
