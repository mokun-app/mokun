/**
 * Where a box sits, said in the author's pixels. A film page lays its text out inside a fixed-size
 * stage (1920×1080) that the viewer scales to the window, so a finding quoted in viewport pixels
 * cannot be checked against the stylesheet. These helpers convert the probe's viewport boxes into the
 * stage's own pixels (or, on a page without a stage, keep the viewport's) and name the part of a box
 * that lies outside what is shown.
 */

import type { StageBox } from "./artifact-motion-frames.js";
import { isRecord } from "../../utils/unknown-record.js";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The coordinate system a finding is quoted in. */
export interface PixelFrame {
  kind: "stage" | "viewport";
  /** Viewport position of the frame's origin. */
  x: number;
  y: number;
  /** Frame pixels per viewport pixel. */
  sx: number;
  sy: number;
  /** The frame's own size. */
  w: number;
  h: number;
}

/** The stage's own size in CSS px: its laid-out size (a flex parent may have shrunk it), else the declared one, else as rendered. */
export function stageSize(stage: StageBox): { w: number; h: number } {
  const layout = stage.layout && stage.layout.w >= 1 && stage.layout.h >= 1 ? stage.layout : null;
  return layout ?? stage.declared ?? { w: stage.w, h: stage.h };
}

/** A sample's frame: the stage in its own pixels (unless it is warped: a projection has no pixels of its own), else the viewport; null when neither is known. */
export function pixelFrame(
  stage: StageBox | null | undefined,
  viewport: { w: number; h: number } | undefined
): PixelFrame | null {
  if (stage && !stage.warped && stage.w >= 1 && stage.h >= 1) {
    const size = stageSize(stage);
    return {
      kind: "stage",
      x: stage.x,
      y: stage.y,
      sx: size.w / stage.w,
      sy: size.h / stage.h,
      w: size.w,
      h: size.h
    };
  }
  return viewport ? { kind: "viewport", x: 0, y: 0, sx: 1, sy: 1, ...viewport } : null;
}

const whole = (value: number): string => {
  const rounded = Math.round(value);
  return rounded < 0 ? `−${-rounded}` : String(rounded);
};

function inFrame(rect: Rect, frame: PixelFrame | null): Rect {
  if (!frame) return rect;
  return {
    x: (rect.x - frame.x) * frame.sx,
    y: (rect.y - frame.y) * frame.sy,
    w: rect.w * frame.sx,
    h: rect.h * frame.sy
  };
}

/** `x 610–1310, y −90–130` — the box in frame pixels. */
export function boxSpan(box: Rect, frame: PixelFrame | null): string {
  const { x, y, w, h } = inFrame(box, frame);
  return `x ${whole(x)}–${whole(x + w)}, y ${whole(y)}–${whole(y + h)}`;
}

/** ` of a 1920×1080 stage` (or viewport); empty when the frame is unknown. */
export function frameName(frame: PixelFrame | null): string {
  return frame ? ` of a ${Math.round(frame.w)}×${Math.round(frame.h)} ${frame.kind}` : "";
}

/** `the top 90 px are outside` — the sides on which `box` reaches past `shown`; empty when it does not. */
export function outsideNote(box: Rect, shown: Rect, frame: PixelFrame | null): string {
  const b = inFrame(box, frame);
  const s = inFrame(shown, frame);
  const sides: Array<[string, number]> = [
    ["top", s.y - b.y],
    ["bottom", b.y + b.h - (s.y + s.h)],
    ["left", s.x - b.x],
    ["right", b.x + b.w - (s.x + s.w)]
  ];
  const parts = sides
    .map(([side, px]): [string, number] => [side, Math.round(px)])
    .filter(([, px]) => px >= 1)
    .map(([side, px]) => `the ${side} ${px} px`);
  return parts.length > 0
    ? `${parts.join(" and ")} ${parts.length > 1 ? "are" : "is"} outside`
    : "";
}

/** `box x 610–1310, y −90–130 of a 1920×1080 stage — the top 90 px are outside`. */
export function placedBox(box: Rect, shown: Rect | null, frame: PixelFrame | null): string {
  const note = shown ? outsideNote(box, shown, frame) : "";
  return `box ${boxSpan(box, frame)}${frameName(frame)}${note ? ` — ${note}` : ""}`;
}

/** A probe's stage box, or null for anything else. */
export function parseStageBox(value: unknown): StageBox | null {
  if (!isRecord(value) || typeof value.w !== "number" || typeof value.h !== "number") return null;
  const size = (side: unknown): { w: number; h: number } | null =>
    isRecord(side) && typeof side.w === "number" && typeof side.h === "number"
      ? { w: side.w, h: side.h }
      : null;
  return {
    name: typeof value.name === "string" ? value.name : "",
    x: typeof value.x === "number" ? value.x : 0,
    y: typeof value.y === "number" ? value.y : 0,
    w: value.w,
    h: value.h,
    declared: size(value.declared),
    ...(value.layout === undefined ? {} : { layout: size(value.layout) }),
    ...(value.warped === true ? { warped: true } : {})
  };
}
