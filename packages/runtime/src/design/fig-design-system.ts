import type { FigFile } from "./fig-file.js";
import { figComponents, figImages, type FigComponent, type FigImageUse } from "./fig-inventory.js";
import {
  chroma,
  contrast,
  guidKey,
  isUserPage,
  luminance,
  NEUTRAL_CHROMA,
  num,
  pageOf,
  refKey,
  solidPaint,
  str,
  type FigColor,
  type FigNode
} from "../tools/artifact/fig-nodes.js";
import {
  figFrequencies,
  figShadows,
  figTextStyles,
  type FigShadow,
  type FigTextStyle
} from "./fig-measures.js";
import {
  colorTokens,
  FigReader,
  isStyle,
  numberTokens,
  readVariables,
  type FigColorToken,
  type FigMode,
  type FigNumberToken
} from "./fig-design-system-declared.js";

/**
 * The design system a Figma file declares, read from structure only:
 *
 * - declared tokens: local styles (`styleType` FILL / TEXT / EFFECT / GRID on
 *   the hidden internal canvas) and variables (`VARIABLE` / `VARIABLE_SET`,
 *   per-mode values, aliases kept as `var()` references);
 * - roles (`--bg`, `--fg`, `--accent`, …) from how the file USES its colors —
 *   fills of top-level frames, of text, of containers, of strokes — each
 *   pointing at the declared token it matches. Names of styles, layers or
 *   pages are carried as labels and never read as meaning.
 */

export const FIG_ROLE_NAMES = [
  "bg",
  "surface",
  "fg",
  "muted",
  "border",
  "accent",
  "accent-on"
] as const;
export type FigRole = (typeof FIG_ROLE_NAMES)[number];

export interface FigRoleValue {
  value: string;
  /** Resolved color per mode slug ("" = base), for dark-mode detection. */
  resolved: Map<string, FigColor>;
  how: string;
}

export interface FigDesignSystem {
  title: string;
  pages: string[];
  components: FigComponent[];
  modes: FigMode[];
  colors: FigColorToken[];
  numbers: FigNumberToken[];
  textStyles: FigTextStyle[];
  shadows: FigShadow[];
  grid: { columns: number; gutter: number; margin: number } | null;
  radii: number[];
  spacing: number[];
  roles: Partial<Record<FigRole, FigRoleValue>>;
  fonts: {
    body?: string;
    display?: string;
    families: Array<{ family: string; weights: number[] }>;
  };
  images: FigImageUse[];
  thumbnail: Uint8Array | null;
  /** Non-neutral declared colors, accent first — the chart series. */
  chart: string[];
}

type Identity = { key: string; value: string; color: FigColor; count: number };

/** Where a node's fill or stroke color comes from: a variable, a style, or a literal. */
function identityOf(
  reader: FigReader,
  node: FigNode,
  paints: "fillPaints" | "strokePaints"
): Omit<Identity, "count"> | null {
  const paint = solidPaint(node[paints]);
  if (!paint) return null;
  const styleRef =
    paints === "fillPaints"
      ? (guidKey(node.inheritFillStyleID) ?? refKey(node.styleIdForFill))
      : (guidKey(node.inheritFillStyleIDForStroke) ?? refKey(node.styleIdForStrokeFill));
  if (paint.variable && reader.varSlug.has(paint.variable)) {
    return {
      key: `var:${paint.variable}`,
      value: `var(--${reader.varSlug.get(paint.variable)})`,
      color: paint.color
    };
  }
  if (styleRef && reader.styleSlug.has(styleRef)) {
    return {
      key: `style:${styleRef}`,
      value: `var(--${reader.styleSlug.get(styleRef)})`,
      color: paint.color
    };
  }
  return { key: `lit:${paint.css}`, value: paint.css, color: paint.color };
}

type UseKind = "page" | "text" | "container" | "stroke";

const CONTAINERS = new Set([
  "FRAME",
  "RECTANGLE",
  "ROUNDED_RECTANGLE",
  "SYMBOL",
  "INSTANCE",
  "SECTION"
]);

function colorUses(reader: FigReader): Record<UseKind, Map<string, Identity>> {
  const uses: Record<UseKind, Map<string, Identity>> = {
    page: new Map(),
    text: new Map(),
    container: new Map(),
    stroke: new Map()
  };
  const add = (kind: UseKind, identity: Omit<Identity, "count"> | null) => {
    if (!identity) return;
    const entry = uses[kind].get(identity.key);
    if (entry) entry.count += 1;
    else uses[kind].set(identity.key, { ...identity, count: 1 });
  };
  for (const node of reader.tree.nodes) {
    if (node.visible === false || node.styleType) continue;
    if (!isUserPage(pageOf(reader.tree, node))) continue;
    const parent = reader.tree.byId.get(
      reader.tree.parentOf.get(reader.tree.idOf.get(node)!) ?? ""
    );
    if (node.type === "TEXT") add("text", identityOf(reader, node, "fillPaints"));
    else if (CONTAINERS.has(str(node.type))) {
      add(parent?.type === "CANVAS" ? "page" : "container", identityOf(reader, node, "fillPaints"));
    }
    if ((num(node.strokeWeight) ?? 0) > 0) add("stroke", identityOf(reader, node, "strokePaints"));
  }
  return uses;
}

const ranked = (map: Map<string, Identity>): Identity[] =>
  [...map.values()].sort((a, b) => b.count - a.count || chroma(b.color) - chroma(a.color));

function deriveRoles(
  reader: FigReader,
  uses: Record<UseKind, Map<string, Identity>>,
  colors: FigColorToken[]
): Partial<Record<FigRole, FigRoleValue>> {
  const roles: Partial<Record<FigRole, FigRoleValue>> = {};
  const resolved = (identity: Omit<Identity, "count">): Map<string, FigColor> => {
    const out = new Map<string, FigColor>([["", identity.color]]);
    const variable = identity.key.startsWith("var:") ? identity.key.slice(4) : null;
    for (const mode of variable ? reader.modes.slice(1) : []) {
      const color = reader.resolveColor(variable!, mode.key);
      if (color) out.set(mode.slug, color);
    }
    return out;
  };
  const set = (role: FigRole, identity: Omit<Identity, "count"> | undefined, how: string) => {
    if (identity) roles[role] = { value: identity.value, resolved: resolved(identity), how };
  };
  const neutral = (identity: Identity) => chroma(identity.color) <= NEUTRAL_CHROMA;
  const bg = ranked(uses.page)[0];
  set("bg", bg, "most used fill of top-level frames");
  const text = ranked(uses.text);
  set("fg", text[0], "most used text color");
  set(
    "muted",
    text.find((entry) => entry.key !== text[0]?.key),
    "second most used text color"
  );
  set(
    "surface",
    ranked(uses.container).find((entry) => entry.key !== bg?.key && neutral(entry)),
    "most used gray container fill other than the page background"
  );
  set("border", ranked(uses.stroke)[0], "most used stroke color");
  const chromatic = ranked(
    new Map([...uses.container, ...uses.text, ...uses.page].filter(([, entry]) => !neutral(entry)))
  );
  set("accent", chromatic[0], "most used colorful fill");

  // A file that only declares tokens (a style library): extremes of its palette.
  const declared = colors.flatMap((token) =>
    token.color && token.color.a >= 0.999
      ? [{ key: token.key, value: `var(--${token.slug})`, color: token.color, count: token.uses }]
      : []
  );
  const grays = declared.filter(neutral).sort((a, b) => luminance(b.color) - luminance(a.color));
  if (!roles.bg) set("bg", grays[0], "lightest declared gray");
  if (!roles.fg && grays.length > 1) set("fg", grays[grays.length - 1], "darkest declared gray");
  if (!roles.accent) {
    const colorful = declared
      .filter((entry) => !neutral(entry))
      .sort((a, b) => chroma(b.color) - chroma(a.color));
    set("accent", colorful[0], "most colorful declared color");
  }
  const accent = roles.accent?.resolved.get("");
  if (accent && roles.bg && roles.fg) {
    const pick =
      contrast(roles.bg.resolved.get("")!, accent) >= contrast(roles.fg.resolved.get("")!, accent)
        ? roles.bg
        : roles.fg;
    roles["accent-on"] = {
      ...pick,
      how: "page or text color, whichever contrasts more with the accent"
    };
  }
  return roles;
}

/** The design system of a decoded `.fig` (`fallbackTitle`: the file's stem). */
export function readFigDesignSystem(fig: FigFile, fallbackTitle: string): FigDesignSystem {
  const reader = new FigReader(fig);
  readVariables(reader);
  // Styles take their identifiers first, so layer uses resolve to them.
  const colors = colorTokens(reader);
  const uses = colorUses(reader);
  for (const token of colors) {
    token.uses = Object.values(uses).reduce(
      (sum, map) => sum + (map.get(token.key)?.count ?? 0),
      0
    );
  }
  const roles = deriveRoles(reader, uses, colors);
  const facts = figFrequencies(reader.tree);
  const accent = roles.accent?.value;
  const series = colors
    .filter(
      (token) =>
        token.color !== null &&
        chroma(token.color) > NEUTRAL_CHROMA &&
        `var(--${token.slug})` !== accent
    )
    .sort((a, b) => b.uses - a.uses)
    .map((token) => `var(--${token.slug})`);
  const fileName = typeof fig.meta?.file_name === "string" ? fig.meta.file_name.trim() : "";
  return {
    title: fileName || fallbackTitle || str(reader.tree.document?.name),
    pages: reader.tree.nodes.filter(isUserPage).map((node) => str(node.name)),
    components: figComponents(reader.tree),
    modes: reader.modes,
    colors,
    numbers: numberTokens(reader),
    textStyles: figTextStyles(reader.tree, reader.slugs, isStyle),
    shadows: figShadows(reader.tree, reader.slugs, isStyle),
    grid: facts.grid,
    radii: facts.radii,
    spacing: facts.spacing,
    roles,
    fonts: facts.fonts,
    images: figImages(reader.tree, fig),
    thumbnail: fig.thumbnail,
    chart: [...(accent ? [accent] : []), ...series]
  };
}
