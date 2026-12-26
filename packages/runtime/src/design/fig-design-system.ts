import type { FigFile } from "./fig-file.js";
import { figComponents, figImages, type FigComponent, type FigImageUse } from "./fig-inventory.js";
import {
  arr,
  chroma,
  colorOf,
  contrast,
  cssColor,
  figTree,
  guidKey,
  isUserPage,
  luminance,
  NEUTRAL_CHROMA,
  num,
  pageOf,
  rec,
  refKey,
  round,
  solidPaint,
  str,
  type FigColor,
  type FigNode,
  type FigTree
} from "../tools/artifact/fig-nodes.js";
import {
  figFrequencies,
  figShadows,
  figTextStyles,
  type FigShadow,
  type FigTextStyle
} from "./fig-measures.js";
import { SlugRegistry } from "./fig-slug.js";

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

export interface FigMode {
  key: string;
  name: string;
  slug: string;
}

export interface FigColorToken {
  /** `style:<id>` / `var:<id>` — the key layer uses are counted under. */
  key: string;
  slug: string;
  name: string;
  source: "style" | "variable";
  /** Base value: a CSS color or `var(--…)`. */
  value: string;
  /** Values for the theme set's other modes, by mode slug. */
  modeValues: Map<string, string>;
  description: string;
  /** Resolved base color (aliases followed). */
  color: FigColor | null;
  uses: number;
}

export interface FigNumberToken {
  slug: string;
  name: string;
  family: "radius" | "spacing" | "number";
  value: string;
  modeValues: Map<string, string>;
}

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

interface Variable {
  node: FigNode;
  setKey: string | null;
  values: Map<string, FigNode>;
}

type Identity = { key: string; value: string; color: FigColor; count: number };

class FigReader {
  readonly tree: FigTree;
  readonly slugs = new SlugRegistry();
  readonly variables = new Map<string, Variable>();
  readonly varSlug = new Map<string, string>();
  readonly styleSlug = new Map<string, string>();
  modes: FigMode[] = [];
  themeSet: string | null = null;
  setFirstMode = new Map<string, string>();

  constructor(readonly fig: FigFile) {
    this.tree = figTree(fig.message);
  }

  /** A variable's value record in a mode (falls back to its set's first mode). */
  valueIn(variable: Variable, mode: string | null): FigNode | null {
    if (mode && variable.values.has(mode)) return variable.values.get(mode)!;
    const first = variable.setKey ? this.setFirstMode.get(variable.setKey) : undefined;
    return (first && variable.values.get(first)) || ([...variable.values.values()][0] ?? null);
  }

  resolveColor(id: string, mode: string | null, depth = 0): FigColor | null {
    const variable = this.variables.get(id);
    if (!variable || depth > 16) return null;
    const value = this.valueIn(variable, mode);
    const color = colorOf(value?.colorValue);
    if (color) return color;
    const alias = refKey(value?.alias);
    return alias ? this.resolveColor(alias, mode, depth + 1) : null;
  }

  /** CSS for a variable's value in a mode: the color, or `var()` of its alias. */
  variableCss(variable: Variable, mode: string | null): string | null {
    const value = this.valueIn(variable, mode);
    const color = colorOf(value?.colorValue);
    if (color) return cssColor(color);
    const float = num(value?.floatValue);
    if (float !== null) return `${round(float)}px`;
    const alias = refKey(value?.alias);
    const slug = alias ? this.varSlug.get(alias) : undefined;
    return slug ? `var(--${slug})` : null;
  }
}

function readVariables(reader: FigReader): void {
  const sets = reader.tree.nodes.filter((node) => node.type === "VARIABLE_SET");
  const modesOf = new Map<string, FigMode[]>();
  for (const set of sets) {
    const id = reader.tree.idOf.get(set)!;
    const modes = arr(set.variableSetModes).flatMap((entry) => {
      const mode = rec(entry);
      const key = guidKey(mode?.id);
      return mode && key ? [{ key, name: str(mode.name), slug: "" }] : [];
    });
    modesOf.set(id, modes);
    if (modes[0]) reader.setFirstMode.set(id, modes[0].key);
  }
  for (const node of reader.tree.nodes.filter((entry) => entry.type === "VARIABLE")) {
    const values = new Map<string, FigNode>();
    for (const entry of arr(rec(node.variableDataValues)?.entries)) {
      const mode = guidKey(rec(entry)?.modeID);
      const value = rec(rec(rec(entry)?.variableData)?.value);
      if (mode && value) values.set(mode, value);
    }
    const id = reader.tree.idOf.get(node)!;
    reader.variables.set(id, { node, setKey: refKey(node.variableSetID), values });
    reader.varSlug.set(id, reader.slugs.take(str(node.name), "token"));
  }
  // The theme set: the multi-mode collection holding the most color variables.
  let best = 0;
  for (const [setId, modes] of modesOf) {
    if (modes.length < 2) continue;
    const colors = [...reader.variables.values()].filter(
      (v) => v.setKey === setId && v.node.variableResolvedType === "COLOR"
    ).length;
    if (colors > best) {
      best = colors;
      reader.themeSet = setId;
    }
  }
  if (reader.themeSet) {
    const modeSlugs = new SlugRegistry();
    reader.modes = modesOf
      .get(reader.themeSet)!
      .map((mode, index) => ({ ...mode, slug: modeSlugs.take(mode.name, `mode-${index + 1}`) }));
  }
}

function modeValuesOf(reader: FigReader, variable: Variable): Map<string, string> {
  const out = new Map<string, string>();
  if (variable.setKey !== reader.themeSet) return out;
  for (const mode of reader.modes.slice(1)) {
    const css = reader.variableCss(variable, mode.key);
    if (css) out.set(mode.slug, css);
  }
  return out;
}

const isStyle = (node: FigNode, type: string): boolean =>
  node.styleType === type && node.isSoftDeletedStyle !== true;

function colorTokens(reader: FigReader): FigColorToken[] {
  const tokens: FigColorToken[] = [];
  for (const node of reader.tree.nodes.filter((entry) => isStyle(entry, "FILL"))) {
    const paint = solidPaint(node.fillPaints);
    if (!paint) continue;
    const id = reader.tree.idOf.get(node)!;
    const slug = reader.slugs.take(str(node.name), "color");
    reader.styleSlug.set(id, slug);
    const variableSlug = paint.variable ? reader.varSlug.get(paint.variable) : undefined;
    tokens.push({
      key: `style:${id}`,
      slug,
      name: str(node.name),
      source: "style",
      value: variableSlug ? `var(--${variableSlug})` : paint.css,
      modeValues: new Map(),
      description: str(node.styleDescription) || str(node.description),
      color: paint.color,
      uses: 0
    });
  }
  for (const [id, variable] of reader.variables) {
    if (variable.node.variableResolvedType !== "COLOR") continue;
    const value = reader.variableCss(variable, null);
    if (!value) continue;
    tokens.push({
      key: `var:${id}`,
      slug: reader.varSlug.get(id)!,
      name: str(variable.node.name),
      source: "variable",
      value,
      modeValues: modeValuesOf(reader, variable),
      description: str(variable.node.description),
      color: reader.resolveColor(id, null),
      uses: 0
    });
  }
  return tokens;
}

function numberTokens(reader: FigReader): FigNumberToken[] {
  return [...reader.variables].flatMap(([id, variable]): FigNumberToken[] => {
    if (variable.node.variableResolvedType !== "FLOAT") return [];
    const value = reader.variableCss(variable, null);
    if (!value) return [];
    const scopes = arr(variable.node.variableScopes);
    const family = scopes.includes("CORNER_RADIUS")
      ? "radius"
      : scopes.includes("GAP")
        ? "spacing"
        : "number";
    return [
      {
        slug: reader.varSlug.get(id)!,
        name: str(variable.node.name),
        family,
        value,
        modeValues: modeValuesOf(reader, variable)
      }
    ];
  });
}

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
