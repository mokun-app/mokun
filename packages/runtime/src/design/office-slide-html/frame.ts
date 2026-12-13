import { degrees, fmt, pxText, type Box } from "./units.js";
import { at, boolAttr, firstChild, numAttr, type XmlElement } from "./xml.js";

/**
 * Shape frames: the `xfrm` of a shape, group or graphic frame in EMU, and the
 * mapping of a coordinate space (the slide, or a group's child space) onto
 * pixels of the element that contains it.
 */

export interface Xfrm {
  x: number;
  y: number;
  cx: number;
  cy: number;
  /** Degrees, clockwise. */
  rot: number;
  flipH: boolean;
  flipV: boolean;
  /** A group's child space. */
  child?: { x: number; y: number; cx: number; cy: number };
}

/** px = (emu - origin) * scale + offset, per axis. */
export interface Mapper {
  ox: number;
  oy: number;
  kx: number;
  ky: number;
  dx: number;
  dy: number;
}

/** The transform held by `holder` (`spPr`, `grpSpPr`, or a `graphicFrame` with a `p:xfrm`). */
export function readXfrm(holder: XmlElement | undefined): Xfrm | undefined {
  const element = holder ? firstChild(holder, "xfrm") : undefined;
  const off = at(element, "off");
  const ext = at(element, "ext");
  const [x, y, cx, cy] = [
    numAttr(off, "x"),
    numAttr(off, "y"),
    numAttr(ext, "cx"),
    numAttr(ext, "cy")
  ];
  if (x === undefined || y === undefined || cx === undefined || cy === undefined) return undefined;
  const chOff = at(element, "chOff");
  const chExt = at(element, "chExt");
  const child = {
    x: numAttr(chOff, "x") ?? x,
    y: numAttr(chOff, "y") ?? y,
    cx: numAttr(chExt, "cx") ?? cx,
    cy: numAttr(chExt, "cy") ?? cy
  };
  return {
    x,
    y,
    cx,
    cy,
    rot: degrees(numAttr(element, "rot") ?? 0),
    flipH: boolAttr(element, "flipH") ?? false,
    flipV: boolAttr(element, "flipV") ?? false,
    ...(at(element, "chOff") || at(element, "chExt") ? { child } : {})
  };
}

/** A frame in the pixels of the space `mapper` maps onto. */
export function boxOf(mapper: Mapper, xfrm: Pick<Xfrm, "x" | "y" | "cx" | "cy">): Box {
  return {
    x: (xfrm.x - mapper.ox) * mapper.kx + mapper.dx,
    y: (xfrm.y - mapper.oy) * mapper.ky + mapper.dy,
    w: xfrm.cx * mapper.kx,
    h: xfrm.cy * mapper.ky
  };
}

/** The mapper of a group's children, relative to the group's own container at `box`. */
export function childMapper(xfrm: Xfrm, box: Box): Mapper {
  const space = xfrm.child ?? { x: xfrm.x, y: xfrm.y, cx: xfrm.cx, cy: xfrm.cy };
  return {
    ox: space.x,
    oy: space.y,
    kx: space.cx > 0 ? box.w / space.cx : 0,
    ky: space.cy > 0 ? box.h / space.cy : 0,
    dx: 0,
    dy: 0
  };
}

/** Absolute placement declarations of a box inside its container. */
export function placement(box: Box): string[] {
  return [
    "position:absolute",
    `left:${pxText(box.x)}`,
    `top:${pxText(box.y)}`,
    `width:${pxText(box.w)}`,
    `height:${pxText(box.h)}`
  ];
}

/** `transform` declaration for rotation (and, when `flip`, mirroring); undefined when neither applies. */
export function transformCss(
  xfrm: Pick<Xfrm, "rot" | "flipH" | "flipV">,
  flip: boolean
): string | undefined {
  const parts: string[] = [];
  if (xfrm.rot) parts.push(`rotate(${fmt(xfrm.rot)}deg)`);
  if (flip && xfrm.flipH) parts.push("scaleX(-1)");
  if (flip && xfrm.flipV) parts.push("scaleY(-1)");
  return parts.length > 0 ? `transform:${parts.join(" ")}` : undefined;
}
