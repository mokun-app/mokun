import { masterKind } from "../design-system-office-catalog.js";
import { readXfrm, type Xfrm } from "./frame.js";
import { attr, childElements, firstChild, localName, numAttr, type XmlElement } from "./xml.js";

/**
 * Placeholder inheritance: a slide placeholder takes position, body properties
 * and text styles from the layout placeholder it matches (same index and type,
 * else the same index, else the same kind), and that one from the master's.
 */

export interface PhInfo {
  type: string;
  idx: number;
}

export interface Inherited {
  layout?: XmlElement;
  master?: XmlElement;
  /** The master text style the placeholder's kind selects. */
  style: "title" | "body" | "other";
}

const HOLDERS = ["nvSpPr", "nvPicPr", "nvGraphicFramePr", "nvCxnSpPr"];

/** The `ph` of a shape, with ECMA-376's defaults (type `obj`, index 0). */
export function phOf(shape: XmlElement): PhInfo | undefined {
  for (const name of HOLDERS) {
    const holder = firstChild(shape, name);
    const nvPr = holder ? firstChild(holder, "nvPr") : undefined;
    const ph = nvPr ? firstChild(nvPr, "ph") : undefined;
    if (ph) return { type: attr(ph, "type") ?? "obj", idx: numAttr(ph, "idx") ?? 0 };
  }
  return undefined;
}

const OTHER_KINDS = new Set(["dt", "ftr", "sldNum", "hdr"]);

export function styleOf(ph: PhInfo): Inherited["style"] {
  const kind = masterKind(ph.type);
  if (kind === "title") return "title";
  return OTHER_KINDS.has(kind) ? "other" : "body";
}

/**
 * The candidate a placeholder inherits from. Only placeholders of the same kind
 * compete (a layout's second body is never the master's date, whatever their
 * indices say): same type and index, else the same index (a placeholder without
 * a type is an `obj`, which a layout may declare as `body`), else the same
 * type, else the first of the kind.
 */
function match(ph: PhInfo, candidates: XmlElement[]): XmlElement | undefined {
  const kind = masterKind(ph.type);
  const infos = candidates.flatMap((shape) => {
    const info = phOf(shape);
    return info && masterKind(info.type) === kind ? [{ shape, info }] : [];
  });
  return (
    infos.find(({ info }) => info.type === ph.type && info.idx === ph.idx) ??
    (ph.idx !== 0 ? infos.find(({ info }) => info.idx === ph.idx) : undefined) ??
    infos.find(({ info }) => info.type === ph.type) ??
    infos[0]
  )?.shape;
}

/** The layout and master placeholders a placeholder inherits from. */
export function inheritFrom(
  ph: PhInfo,
  layoutShapes: readonly XmlElement[],
  masterShapes: readonly XmlElement[]
): Inherited {
  const layout = match(ph, [...layoutShapes]);
  const viaLayout = layout ? (phOf(layout) ?? ph) : ph;
  const master = match(viaLayout, [...masterShapes]);
  return { ...(layout ? { layout } : {}), ...(master ? { master } : {}), style: styleOf(ph) };
}

/** Top-level shapes of a shape tree (children of `p:spTree`) that carry a placeholder. */
export const placeholderShapes = (tree: XmlElement): XmlElement[] =>
  childElements(tree).filter(
    (child) => ["sp", "pic", "graphicFrame"].includes(localName(child.name)) && phOf(child)
  );

/** The layout's and master's placeholder shapes a slide's placeholders inherit from. */
export interface InheritanceShapes {
  layoutShapes: XmlElement[];
  masterShapes: XmlElement[];
}

/** A graphic frame carries its `xfrm` itself; the other shapes in `spPr`. */
const frameHolder = (element: XmlElement): XmlElement | undefined =>
  localName(element.name) === "graphicFrame" ? element : firstChild(element, "spPr");

/** The frame a placeholder inherits: its layout placeholder's, else the master's. */
export function inheritedXfrm(ph: PhInfo, shapes: InheritanceShapes): Xfrm | undefined {
  const inherited = inheritFrom(ph, shapes.layoutShapes, shapes.masterShapes);
  return [inherited.layout, inherited.master]
    .map((shape) => readXfrm(shape && frameHolder(shape)))
    .find((found) => found !== undefined);
}

/** The frame of a shape, picture or graphic frame: its own, else the layout placeholder's, else the master's. */
export function resolveXfrm(
  shape: XmlElement,
  shapes: InheritanceShapes,
  chrome: boolean
): Xfrm | undefined {
  const ph = chrome ? undefined : phOf(shape);
  return readXfrm(frameHolder(shape)) ?? (ph ? inheritedXfrm(ph, shapes) : undefined);
}
