import { contrastRatio, relativeLuminance } from "../../utils/design-system-contrast.js";
import type { KiwiValue } from "../../design/fig-kiwi.js";

/**
 * Typed reads over a decoded Figma document (`fig-file.ts`): the node list as
 * a tree, colors, paints and variable bindings. Field names are the ones the
 * file's own schema declares (`NodeChange`, `Paint`, `VariableData`, …); a
 * field a file lacks reads as absent, never as an error.
 */

export type FigRecord = { [field: string]: KiwiValue };
export type FigNode = FigRecord;

export interface FigColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export const rec = (value: KiwiValue | undefined): FigRecord | null =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  !(value instanceof Uint8Array)
    ? value
    : null;

export const arr = (value: KiwiValue | undefined): KiwiValue[] =>
  Array.isArray(value) ? value : [];

export const num = (value: KiwiValue | undefined): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

export const str = (value: KiwiValue | undefined): string =>
  typeof value === "string" ? value : "";

/** `sessionID:localID` of a `GUID` struct, or null. */
export function guidKey(value: KiwiValue | undefined): string | null {
  const guid = rec(value);
  const session = num(guid?.sessionID);
  const local = num(guid?.localID);
  return session === null || local === null ? null : `${session}:${local}`;
}

/** Id of a `{ guid: GUID }` reference message (`VariableID`, `VariableSetID`, `StyleId`). */
export const refKey = (value: KiwiValue | undefined): string | null => guidKey(rec(value)?.guid);

export function colorOf(value: KiwiValue | undefined): FigColor | null {
  const color = rec(value);
  const r = num(color?.r);
  const g = num(color?.g);
  const b = num(color?.b);
  if (r === null || g === null || b === null) return null;
  return { r, g, b, a: num(color?.a) ?? 1 };
}

const channel = (unit: number): number => Math.round(Math.min(1, Math.max(0, unit)) * 255);

/** Trimmed decimal: `11.8636` → `11.86`, `4` → `4`. */
export const round = (value: number, digits = 2): string => String(Number(value.toFixed(digits)));

/** CSS color: `#RRGGBB` when opaque, else `rgba(…)`; `opacity` multiplies alpha. */
export function cssColor(color: FigColor, opacity = 1): string {
  const alpha = Math.min(1, Math.max(0, color.a * opacity));
  const [r, g, b] = [color.r, color.g, color.b].map(channel) as [number, number, number];
  if (alpha >= 0.999) {
    return `#${[r, g, b].map((part) => part.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
  }
  return `rgba(${r}, ${g}, ${b}, ${round(alpha)})`;
}

/** Spread of the channels (0 = gray): how colorful a color reads, model-free. */
export const chroma = (color: FigColor): number =>
  Math.max(color.r, color.g, color.b) - Math.min(color.r, color.g, color.b);

/**
 * Channel spread at or below this reads as gray. 0.1 ≈ 25/255: farther than
 * the rounding of an 8-bit "gray" with a tint (e.g. #F4F5F7, spread 3/255),
 * well short of the dullest brand blues (#4A5D7E, spread 52/255).
 * @provenance measured
 */
export const NEUTRAL_CHROMA = 0.1;

/** WCAG relative luminance. */
export const luminance = (color: FigColor): number =>
  relativeLuminance([color.r, color.g, color.b]);

export const contrast = (a: FigColor, b: FigColor): number =>
  contrastRatio([a.r, a.g, a.b], [b.r, b.g, b.b]);

/** Parse a `#RRGGBB` / `rgba()` string this module wrote back into a color. */
export function parseCssColor(value: string): FigColor | null {
  const hex = /^#([0-9a-f]{6})$/i.exec(value)?.[1];
  if (hex) {
    const int = Number.parseInt(hex, 16);
    return {
      r: ((int >> 16) & 255) / 255,
      g: ((int >> 8) & 255) / 255,
      b: (int & 255) / 255,
      a: 1
    };
  }
  const rgba = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(value);
  return rgba
    ? {
        r: Number(rgba[1]) / 255,
        g: Number(rgba[2]) / 255,
        b: Number(rgba[3]) / 255,
        a: Number(rgba[4])
      }
    : null;
}

export interface FigSolidPaint {
  color: FigColor;
  css: string;
  /** The variable the paint is bound to (`colorVar` alias), when any. */
  variable: string | null;
}

const visible = (record: FigRecord): boolean => record.visible !== false;

/** The first visible solid paint of a paint list. */
export function solidPaint(paints: KiwiValue | undefined): FigSolidPaint | null {
  for (const entry of arr(paints)) {
    const paint = rec(entry);
    if (!paint || !visible(paint) || paint.type !== "SOLID") continue;
    const color = colorOf(paint.color);
    if (!color) continue;
    const opacity = num(paint.opacity) ?? 1;
    if (opacity <= 0) continue;
    const alias = rec(rec(rec(paint.colorVar)?.value)?.alias);
    return { color, css: cssColor(color, opacity), variable: refKey(alias ?? undefined) };
  }
  return null;
}

/** The nodes of a document as a tree (removed nodes dropped), children in canvas order. */
export interface FigTree {
  nodes: FigNode[];
  byId: Map<string, FigNode>;
  idOf: Map<FigNode, string>;
  parentOf: Map<string, string>;
  children: Map<string, FigNode[]>;
  document: FigNode | null;
}

export function figTree(message: FigRecord): FigTree {
  const nodes = arr(message.nodeChanges).flatMap((entry) => {
    const node = rec(entry);
    return node && node.phase !== "REMOVED" && guidKey(node.guid) ? [node] : [];
  });
  const byId = new Map<string, FigNode>();
  const idOf = new Map<FigNode, string>();
  for (const node of nodes) {
    const id = guidKey(node.guid)!;
    byId.set(id, node);
    idOf.set(node, id);
  }
  const parentOf = new Map<string, string>();
  const children = new Map<string, FigNode[]>();
  for (const node of nodes) {
    const parent = guidKey(rec(node.parentIndex)?.guid);
    if (!parent || !byId.has(parent)) continue;
    parentOf.set(idOf.get(node)!, parent);
    const siblings = children.get(parent);
    if (siblings) siblings.push(node);
    else children.set(parent, [node]);
  }
  const position = (node: FigNode) => str(rec(node.parentIndex)?.position);
  for (const list of children.values()) {
    list.sort((a, b) => (position(a) < position(b) ? -1 : position(a) > position(b) ? 1 : 0));
  }
  return {
    nodes,
    byId,
    idOf,
    parentOf,
    children,
    document: nodes.find((node) => node.type === "DOCUMENT") ?? null
  };
}

const nearestMemo = new WeakMap<FigTree, Map<string, Map<FigNode, FigNode | null>>>();

/**
 * The node itself or its nearest ancestor that satisfies `test`, else null.
 * Answers are shared along each parent chain and kept per tree under `name`,
 * so asking for every node of a deep document stays linear; a parent cycle
 * ends the walk instead of looping.
 */
export function nearestSelfOrAncestor(
  tree: FigTree,
  node: FigNode,
  name: string,
  test: (candidate: FigNode) => boolean
): FigNode | null {
  let byName = nearestMemo.get(tree);
  if (!byName) nearestMemo.set(tree, (byName = new Map<string, Map<FigNode, FigNode | null>>()));
  let memo = byName.get(name);
  if (!memo) byName.set(name, (memo = new Map<FigNode, FigNode | null>()));
  const path: FigNode[] = [];
  const seen = new Set<FigNode>();
  let result: FigNode | null = null;
  for (let current: FigNode | undefined = node; current && !seen.has(current);) {
    const known = memo.get(current);
    if (known !== undefined) {
      result = known;
      break;
    }
    if (test(current)) {
      result = current;
      memo.set(current, current);
      break;
    }
    seen.add(current);
    path.push(current);
    current = tree.byId.get(tree.parentOf.get(tree.idOf.get(current) ?? "") ?? "");
  }
  for (const visited of path) memo.set(visited, result);
  return result;
}

/** The page (`CANVAS`) a node sits on, or null. */
export const pageOf = (tree: FigTree, node: FigNode): FigNode | null =>
  nearestSelfOrAncestor(tree, node, "page", (candidate) => candidate.type === "CANVAS");

/** Pages the user sees — not Figma's hidden `internalOnly` canvas that keeps styles. */
export const isUserPage = (node: FigNode | null): boolean =>
  node?.type === "CANVAS" && node.internalOnly !== true;
