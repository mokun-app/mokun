import type { ShapePath } from "./geometry-preset.js";
import { PathBuilder } from "./path-builder.js";
import { ANGLE_UNIT } from "./units.js";
import {
  attr,
  boolAttr,
  childElements,
  firstChild,
  localName,
  numAttr,
  type XmlElement
} from "./xml.js";

/**
 * `a:custGeom`: each `a:path` has its own coordinate space (`w` × `h`) that is
 * stretched over the shape's box; its commands become SVG path data.
 */

function pointsOf(command: XmlElement): Array<[number, number]> | null {
  const points = childElements(command, "pt").map((pt): [number, number] => [
    Number(attr(pt, "x")),
    Number(attr(pt, "y"))
  ]);
  return points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)) ? points : null;
}

function applyCommand(path: PathBuilder, command: XmlElement): void {
  const name = localName(command.name);
  if (name === "close") {
    path.close();
    return;
  }
  if (name === "arcTo") {
    const [wR, hR, st, sw] = ["wR", "hR", "stAng", "swAng"].map((key) => numAttr(command, key));
    if (wR !== undefined && hR !== undefined && st !== undefined && sw !== undefined) {
      path.arcTo(wR, hR, st / ANGLE_UNIT, sw / ANGLE_UNIT);
    }
    return;
  }
  const p = pointsOf(command);
  if (!p) return;
  if (name === "moveTo" && p[0]) path.moveTo(...p[0]);
  else if (name === "lnTo" && p[0]) path.lineTo(...p[0]);
  else if (name === "cubicBezTo" && p.length === 3) path.cubicTo(...p[0]!, ...p[1]!, ...p[2]!);
  else if (name === "quadBezTo" && p.length === 2) path.quadTo(...p[0]!, ...p[1]!);
}

/**
 * The paths of a custom geometry in a `w` × `h` pixel box; `extent` (EMU) is the
 * path space of a path that names none.
 */
export function customPaths(
  geometry: XmlElement,
  box: { w: number; h: number },
  extent: { cx: number; cy: number }
): ShapePath[] {
  const list = firstChild(geometry, "pathLst");
  return childElements(list ?? geometry, "path").flatMap((element) => {
    const spaceW = numAttr(element, "w") || extent.cx;
    const spaceH = numAttr(element, "h") || extent.cy;
    if (!(spaceW > 0 && spaceH > 0)) return [];
    const path = new PathBuilder(box.w / spaceW, box.h / spaceH);
    for (const command of childElements(element)) applyCommand(path, command);
    const d = path.toString();
    if (d === "") return [];
    return [
      {
        d,
        fill: attr(element, "fill") !== "none",
        stroke: boolAttr(element, "stroke") ?? true
      }
    ];
  });
}
