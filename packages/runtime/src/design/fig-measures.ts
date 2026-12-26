import {
  arr,
  colorOf,
  cssColor,
  guidKey,
  isUserPage,
  num,
  pageOf,
  rec,
  refKey,
  round,
  str,
  type FigNode,
  type FigTree
} from "../tools/artifact/fig-nodes.js";
import type { KiwiValue } from "./fig-kiwi.js";
import type { SlugRegistry } from "./fig-slug.js";

/**
 * Type, effect and layout facts of a Figma file: text and effect styles as
 * declared, and the radii, spacing, grid and fonts the user's pages actually
 * use (counted, most frequent first). Structure only.
 */

export interface FigTextStyle {
  slug: string;
  name: string;
  family: string;
  /** The font's own style name (`Semi Bold Italic`), as written. */
  fontStyle: string;
  /** Numeric weight from the file's font metadata, when it has one. */
  weight: number | null;
  size: number | null;
  /** CSS line height (`24px`, `150%`, `normal`), or "". */
  lineHeight: string;
  /** CSS letter spacing (`0.5px`, `-0.02em`), or "". */
  letterSpacing: string;
  uses: number;
}

export interface FigShadow {
  /** Identifier of a declared effect style; null for a shadow only used on layers. */
  slug: string | null;
  name: string;
  css: string;
  blur: number;
  uses: number;
}

type IsStyle = (node: FigNode, type: string) => boolean;

/** Nodes on the user's pages (not Figma's hidden style canvas), visible. */
const pageNodes = (tree: FigTree): FigNode[] =>
  tree.nodes.filter(
    (node) => node.visible !== false && !node.styleType && isUserPage(pageOf(tree, node))
  );

function countRefs(tree: FigTree, fields: Array<[string, "guid" | "ref"]>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const node of pageNodes(tree)) {
    for (const [field, kind] of fields) {
      const id = kind === "guid" ? guidKey(node[field]) : refKey(node[field]);
      if (id) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
        break;
      }
    }
  }
  return counts;
}

/** `family|style` → numeric weight, from every text node's font metadata. */
function fontWeights(tree: FigTree): Map<string, number> {
  const weights = new Map<string, number>();
  for (const node of tree.nodes) {
    for (const entry of arr(rec(node.textData)?.fontMetaData)) {
      const meta = rec(entry);
      const key = rec(meta?.key);
      const weight = num(meta?.fontWeight);
      if (key && weight !== null) weights.set(`${str(key.family)}|${str(key.style)}`, weight);
    }
  }
  return weights;
}

export function cssLineHeight(value: FigNode | null): string {
  const amount = num(value?.value);
  if (amount === null) return "";
  if (value!.units === "PIXELS") return `${round(amount)}px`;
  if (value!.units === "PERCENT") return amount === 100 ? "normal" : `${round(amount)}%`;
  return round(amount);
}

export function cssLetterSpacing(value: FigNode | null): string {
  const amount = num(value?.value);
  if (amount === null || amount === 0) return "";
  return value!.units === "PERCENT" ? `${round(amount / 100, 3)}em` : `${round(amount)}px`;
}

export function figTextStyles(
  tree: FigTree,
  slugs: SlugRegistry,
  isStyle: IsStyle
): FigTextStyle[] {
  const weights = fontWeights(tree);
  const uses = countRefs(tree, [
    ["inheritTextStyleID", "guid"],
    ["styleIdForText", "ref"]
  ]);
  return tree.nodes
    .filter((node) => isStyle(node, "TEXT"))
    .map((node) => {
      const font = rec(node.fontName);
      const family = str(font?.family);
      const fontStyle = str(font?.style);
      return {
        slug: slugs.take(str(node.name), "text"),
        name: str(node.name),
        family,
        fontStyle,
        weight: weights.get(`${family}|${fontStyle}`) ?? null,
        size: num(node.fontSize),
        lineHeight: cssLineHeight(rec(node.lineHeight)),
        letterSpacing: cssLetterSpacing(rec(node.letterSpacing)),
        uses: uses.get(tree.idOf.get(node)!) ?? 0
      };
    });
}

/** CSS `box-shadow` of an effect list's visible shadows, with the largest blur; null without any. */
export function cssShadow(effects: KiwiValue | undefined): { css: string; blur: number } | null {
  const parts: string[] = [];
  let blur = 0;
  for (const entry of arr(effects)) {
    const effect = rec(entry);
    if (!effect || effect.visible === false) continue;
    if (effect.type !== "DROP_SHADOW" && effect.type !== "INNER_SHADOW") continue;
    const offset = rec(effect.offset);
    const color = colorOf(effect.color);
    const radius = num(effect.radius) ?? 0;
    blur = Math.max(blur, radius);
    parts.push(
      [
        effect.type === "INNER_SHADOW" ? "inset" : "",
        `${round(num(offset?.x) ?? 0)}px`,
        `${round(num(offset?.y) ?? 0)}px`,
        `${round(radius)}px`,
        `${round(num(effect.spread) ?? 0)}px`,
        color ? cssColor(color) : "rgba(0, 0, 0, 0.25)"
      ]
        .filter(Boolean)
        .join(" ")
    );
  }
  return parts.length > 0 ? { css: parts.join(", "), blur } : null;
}

export function figShadows(tree: FigTree, slugs: SlugRegistry, isStyle: IsStyle): FigShadow[] {
  const uses = countRefs(tree, [
    ["inheritEffectStyleID", "guid"],
    ["styleIdForEffect", "ref"]
  ]);
  const declared = tree.nodes.flatMap((node): FigShadow[] => {
    if (!isStyle(node, "EFFECT")) return [];
    const shadow = cssShadow(node.effects);
    return shadow
      ? [
          {
            slug: slugs.take(str(node.name), "shadow"),
            name: str(node.name),
            ...shadow,
            uses: uses.get(tree.idOf.get(node)!) ?? 0
          }
        ]
      : [];
  });
  if (declared.length > 0) return declared;
  // No effect styles: the shadows layers use, most used first.
  const used = new Map<string, FigShadow>();
  for (const node of pageNodes(tree)) {
    const shadow = cssShadow(node.effects);
    if (!shadow) continue;
    const entry = used.get(shadow.css);
    if (entry) entry.uses += 1;
    else used.set(shadow.css, { slug: null, name: "", ...shadow, uses: 1 });
  }
  return [...used.values()].sort((a, b) => b.uses - a.uses);
}

const bump = (counts: Map<number, number>, value: number | null) => {
  if (value === null || !(value > 0)) return;
  const key = Number(value.toFixed(2));
  counts.set(key, (counts.get(key) ?? 0) + 1);
};

/** The `limit` most frequent values, ascending. */
const mostUsed = (counts: Map<number, number>, limit: number): number[] =>
  [...counts]
    .sort(([va, a], [vb, b]) => b - a || va - vb)
    .slice(0, limit)
    .map(([value]) => value)
    .sort((a, b) => a - b);

const RADIUS_NODES = new Set(["FRAME", "RECTANGLE", "ROUNDED_RECTANGLE", "SYMBOL", "INSTANCE"]);
const SPACING_FIELDS = [
  "stackSpacing",
  "stackPadding",
  "stackHorizontalPadding",
  "stackVerticalPadding",
  "stackPaddingRight",
  "stackPaddingBottom",
  "stackCounterSpacing",
  "gridRowGap",
  "gridColumnGap"
];
/**
 * The three radius roles the theme schema names (`--radius-sm/md/lg`).
 * @provenance contract
 */
const RADIUS_STEPS = 3;
/**
 * A spacing scale as long as the common 4/8-point scales (4 … 64 in 8 steps).
 * @provenance design
 */
const SPACING_STEPS = 8;

export interface FigLayoutFacts {
  radii: number[];
  spacing: number[];
  grid: { columns: number; gutter: number; margin: number } | null;
  fonts: {
    body?: string;
    display?: string;
    families: Array<{ family: string; weights: number[] }>;
  };
}

export function figFrequencies(tree: FigTree): FigLayoutFacts {
  const radii = new Map<number, number>();
  const spacing = new Map<number, number>();
  const grids = new Map<
    string,
    { columns: number; gutter: number; margin: number; count: number }
  >();
  const families = new Map<string, { count: number; weights: Set<number> }>();
  let largestFamily = "";
  let largestSize = -1;
  const weights = fontWeights(tree);

  const addGrids = (node: FigNode) => {
    for (const entry of arr(node.layoutGrids)) {
      const grid = rec(entry);
      const columns = num(grid?.numSections);
      if (!grid || grid.visible === false || grid.axis !== "X" || !columns || columns <= 1)
        continue;
      const value = { columns, gutter: num(grid.gutterSize) ?? 0, margin: num(grid.offset) ?? 0 };
      const key = JSON.stringify(value);
      const known = grids.get(key);
      if (known) known.count += 1;
      else grids.set(key, { ...value, count: 1 });
    }
  };
  for (const node of tree.nodes) if (node.styleType === "GRID") addGrids(node);

  for (const node of pageNodes(tree)) {
    if (RADIUS_NODES.has(str(node.type))) bump(radii, num(node.cornerRadius));
    if (node.stackMode && node.stackMode !== "NONE") {
      for (const field of SPACING_FIELDS) bump(spacing, num(node[field]));
    }
    addGrids(node);
    if (node.type !== "TEXT") continue;
    const font = rec(node.fontName);
    const family = str(font?.family);
    if (!family) continue;
    const entry = families.get(family) ?? { count: 0, weights: new Set<number>() };
    entry.count += 1;
    const weight = weights.get(`${family}|${str(font?.style)}`);
    if (weight !== undefined) entry.weights.add(weight);
    families.set(family, entry);
    const size = num(node.fontSize) ?? 0;
    if (size > largestSize) {
      largestFamily = family;
      largestSize = size;
    }
  }
  const byUse = [...families].sort(([, a], [, b]) => b.count - a.count);
  const body = byUse[0]?.[0];
  const display = largestFamily && largestFamily !== body ? largestFamily : undefined;
  const grid = [...grids.values()].sort((a, b) => b.count - a.count)[0];
  return {
    radii: mostUsed(radii, RADIUS_STEPS),
    spacing: mostUsed(spacing, SPACING_STEPS),
    grid: grid ? { columns: grid.columns, gutter: grid.gutter, margin: grid.margin } : null,
    fonts: {
      ...(body ? { body } : {}),
      ...(display ? { display } : {}),
      families: byUse.map(([family, entry]) => ({
        family,
        weights: [...entry.weights].sort((a, b) => a - b)
      }))
    }
  };
}
