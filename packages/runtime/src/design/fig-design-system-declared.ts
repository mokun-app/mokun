/**
 * The tokens a Figma file declares: local styles and variables with their
 * per-mode values and aliases.
 */

import type { FigFile } from "./fig-file.js";
import {
  arr,
  colorOf,
  cssColor,
  figTree,
  guidKey,
  num,
  rec,
  refKey,
  round,
  solidPaint,
  str,
  type FigColor,
  type FigNode,
  type FigTree
} from "../tools/artifact/fig-nodes.js";
import { SlugRegistry } from "./fig-slug.js";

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

interface Variable {
  node: FigNode;
  setKey: string | null;
  values: Map<string, FigNode>;
}

export class FigReader {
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

export function readVariables(reader: FigReader): void {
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

export const isStyle = (node: FigNode, type: string): boolean =>
  node.styleType === type && node.isSoftDeletedStyle !== true;

export function colorTokens(reader: FigReader): FigColorToken[] {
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

export function numberTokens(reader: FigReader): FigNumberToken[] {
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
