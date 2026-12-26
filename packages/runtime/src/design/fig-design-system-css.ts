/** A Figma design system as `tokens.css`. */

import { withStatusOnRoles } from "./design-on-roles.js";
import { withSystemMarker } from "./design-system-marker.js";
import { designThemeFromCss } from "./design-system-theme.js";
import { cssCommentText, cssQuoted } from "./design-system-tokens.js";
import { FIG_ROLE_NAMES, type FigDesignSystem, type FigRole } from "./fig-design-system.js";
import type { FigMode, FigNumberToken } from "./fig-design-system-declared.js";
import { luminance, round } from "../tools/artifact/fig-nodes.js";

const FONT_FALLBACK = "system-ui, sans-serif";

export const fontStack = (family: string): string => `${cssQuoted(family)}, ${FONT_FALLBACK}`;

type Lines = string[];

/** A number variable's property: radius / spacing variables carry the schema's prefix once. */
export function numberName(token: FigNumberToken): string {
  const prefix = token.family === "radius" ? "radius" : token.family === "spacing" ? "space" : "";
  if (!prefix || token.slug === prefix || token.slug.startsWith(`${prefix}-`)) return token.slug;
  return `${prefix}-${token.slug}`;
}

/** The CSS custom properties of the base block, grouped with comments. */
function baseBlock(system: FigDesignSystem): { lines: Lines; roleLines: Map<FigRole, string> } {
  const lines: Lines = [];
  const group = (comment: string, entries: Lines) => {
    if (entries.length === 0) return;
    lines.push(`  /* ${comment} */`, ...entries);
  };
  group(
    "Declared colors (styles and variables)",
    system.colors.map((token) => `  --${token.slug}: ${token.value};`)
  );
  group(
    "Declared numbers (variables)",
    system.numbers.map((token) => `  --${numberName(token)}: ${token.value};`)
  );

  // Roles the declared names already fill (the theme reader's own reading) stay theirs.
  const declared = designThemeFromCss(`:root {\n${lines.join("\n")}\n}`)?.palettes[0] ?? {};
  const roleLines = new Map<FigRole, string>();
  for (const role of FIG_ROLE_NAMES) {
    const value = system.roles[role];
    if (!value || declared[role] !== undefined) continue;
    roleLines.set(role, `  --${role}: ${value.value};`);
  }
  group("Roles, from how the file's layers use its colors", [...roleLines.values()]);

  const fonts: Lines = [];
  if (system.fonts.body) fonts.push(`  --font-body: ${fontStack(system.fonts.body)};`);
  if (system.fonts.display) fonts.push(`  --font-display: ${fontStack(system.fonts.display)};`);
  for (const style of system.textStyles) {
    if (!style.family || style.size === null) continue;
    const size = `${round(style.size)}px${style.lineHeight ? `/${style.lineHeight}` : ""}`;
    fonts.push(
      `  --text-${style.slug}: ${style.weight ?? 400} ${size} ${fontStack(style.family)};`
    );
  }
  group("Type", fonts);

  group(
    "Radii",
    radiusSteps(system).map(([step, value]) => `  --radius-${step}: ${value};`)
  );
  const gapVars = system.numbers.some((token) => token.family === "spacing");
  group(
    "Spacing, the most used auto-layout gaps and paddings",
    gapVars ? [] : system.spacing.map((value, i) => `  --space-${i + 1}: ${round(value)}px;`)
  );

  const shadows: Lines = system.shadows
    .filter((shadow) => shadow.slug)
    .map((shadow) => `  --shadow-${shadow.slug}: ${shadow.css};`);
  const ranked = [...system.shadows]
    .sort((a, b) => b.uses - a.uses)
    .slice(0, 3)
    .sort((a, b) => a.blur - b.blur);
  shadows.push(...stepped(ranked, "shadow", (shadow) => shadow.css));
  group("Shadows", shadows);

  if (system.grid) {
    group("Layout grid", [
      `  --grid-columns: ${system.grid.columns};`,
      `  --grid-gutter: ${round(system.grid.gutter)}px;`,
      `  --grid-margin: ${round(system.grid.margin)}px;`
    ]);
  }
  group(
    "Chart series: the accent, then the other colorful declared colors",
    system.chart.map((value, i) => `  --chart-${i + 1}: ${value};`)
  );
  return { lines, roleLines };
}

/**
 * `sm` / `md` / `lg`: the radius variables (smallest three, as references)
 * when the file declares any, else the three most used layer radii.
 */
export function radiusSteps(system: FigDesignSystem): Array<[string, string]> {
  const declared = system.numbers
    .filter((token) => token.family === "radius")
    .map((token) => ({ px: Number.parseFloat(token.value), name: numberName(token) }));
  if (declared.some((token) => STEPS.some((step) => token.name === `radius-${step}`))) return [];
  const values =
    declared.length > 0
      ? declared
          .filter((token) => Number.isFinite(token.px))
          .sort((a, b) => a.px - b.px)
          .map((token) => `var(--${token.name})`)
      : system.radii.map((value) => `${round(value)}px`);
  return stepNames(values.length).map((step, i) => [step, values[i]!]);
}

const STEPS = ["sm", "md", "lg"];
const stepNames = (count: number): string[] =>
  count === 0 ? [] : count === 1 ? ["md"] : count === 2 ? ["sm", "md"] : STEPS;

/** `--<name>-sm/md/lg` for one to three ascending values (one value = `md`). */
function stepped<T>(values: readonly T[], name: string, css: (value: T) => string): Lines {
  const steps = stepNames(Math.min(3, values.length));
  return values.slice(0, 3).map((value, i) => `  --${name}-${steps[i]}: ${css(value)};`);
}

/** The block of one extra mode: its token values and the roles re-declared over them. */
function modeBlock(system: FigDesignSystem, mode: FigMode, roleLines: Map<FigRole, string>): Lines {
  const lines = [...system.colors, ...system.numbers].flatMap((token) => {
    const value = token.modeValues.get(mode.slug);
    if (!value) return [];
    return [`  --${"family" in token ? numberName(token) : token.slug}: ${value};`];
  });
  if (lines.length === 0) return [];
  // The theme reader reads roles per block: re-declare the ones that reference tokens.
  for (const line of roleLines.values()) if (line.includes("var(--")) lines.push(line);
  return lines;
}

/** The extra mode that is the dark variant: a page background darker than the base and nearer black. */
function darkMode(system: FigDesignSystem): FigMode | null {
  const bg = system.roles.bg?.resolved;
  const base = bg?.get("");
  if (!bg || !base) return null;
  let best: { mode: FigMode; lum: number } | null = null;
  for (const mode of system.modes.slice(1)) {
    const color = bg.get(mode.slug);
    const lum = color ? luminance(color) : 1;
    if (lum < luminance(base) && lum < 0.5 && (!best || lum < best.lum)) best = { mode, lum };
  }
  return best?.mode ?? null;
}

const indent = (lines: Lines): Lines => lines.map((line) => `  ${line}`);

export function renderFigTokensCss(system: FigDesignSystem): string {
  const { lines, roleLines } = baseBlock(system);
  const out = [
    `/* Design tokens of the Figma file "${cssCommentText(system.title)}", read locally from the .fig. */`,
    ":root {",
    ...lines,
    "}"
  ];
  const dark = darkMode(system);
  for (const mode of system.modes.slice(1)) {
    const block = modeBlock(system, mode, roleLines);
    if (block.length === 0) continue;
    out.push("", `/* Mode "${cssCommentText(mode.name)}" */`);
    if (mode === dark) {
      out.push(
        "@media (prefers-color-scheme: dark) {",
        '  :root:not([data-theme="light"]) {',
        ...indent(block),
        "  }",
        "}",
        ':root[data-theme="dark"] {',
        ...block,
        "}"
      );
    } else {
      out.push(`:root[data-theme="${mode.slug}"] {`, ...block, "}");
    }
  }
  return withSystemMarker(withStatusOnRoles(`${out.join("\n")}\n`));
}
