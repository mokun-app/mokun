import { withStatusOnRoles } from "./design-on-roles.js";
import { withSystemMarker } from "./design-system-marker.js";
import { designThemeFromCss } from "./design-system-theme.js";
import { cssCommentText, cssQuoted } from "./design-system-tokens.js";
import { designWarning, type DesignWarning } from "./design-warning.js";
import type {
  FigColorToken,
  FigDesignSystem,
  FigMode,
  FigNumberToken,
  FigRole
} from "./fig-design-system.js";
import { FIG_ROLE_NAMES } from "./fig-design-system.js";
import { luminance, round } from "../tools/artifact/fig-nodes.js";
import { SlugRegistry } from "./fig-slug.js";

/**
 * A Figma design system (`fig-design-system.ts`) as the files a design system
 * keeps in `design-system/` — the layout the theme reader
 * (`design-system-theme.ts`) and the importer (`design-system-import.ts`)
 * share: `tokens.css` (the token schema `--bg`, `--fg`, `--accent`, …,
 * `--font-*`, `--radius-*`, `--space-*`, `--shadow-*`, `--chart-*`; a dark
 * mode as `prefers-color-scheme` + `[data-theme="dark"]`), a list-shaped
 * `tokens.json` (DESIGN.md's tables), `README.md`, `design-system.json`,
 * `assets/` (images from components under `assets/logos/`) and the file's
 * thumbnail. Fonts are not stored in a `.fig`: a warning names the families.
 */

export interface FigDesignSystemFiles {
  title: string;
  files: Map<string, Uint8Array>;
  warnings: DesignWarning[];
}

const encoder = new TextEncoder();
const FONT_FALLBACK = "system-ui, sans-serif";

const fontStack = (family: string): string => `${cssQuoted(family)}, ${FONT_FALLBACK}`;

function imageExtension(bytes: Uint8Array): string | null {
  const head = (n: number) => [...bytes.subarray(0, n)];
  const is = (magic: number[]) => head(magic.length).every((byte, i) => byte === magic[i]);
  if (is([0x89, 0x50, 0x4e, 0x47])) return "png";
  if (is([0xff, 0xd8, 0xff])) return "jpg";
  if (is([0x47, 0x49, 0x46, 0x38])) return "gif";
  if (is([0x52, 0x49, 0x46, 0x46]) && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP") {
    return "webp";
  }
  const text = new TextDecoder().decode(bytes.subarray(0, 256)).trimStart();
  return text.startsWith("<svg") || (text.startsWith("<?xml") && text.includes("<svg"))
    ? "svg"
    : null;
}

type Lines = string[];

/** A number variable's property: radius / spacing variables carry the schema's prefix once. */
function numberName(token: FigNumberToken): string {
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
function radiusSteps(system: FigDesignSystem): Array<[string, string]> {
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

const colorValue = (
  system: FigDesignSystem,
  token: FigColorToken
): string | Record<string, string> =>
  system.modes.length > 1 && token.modeValues.size > 0
    ? Object.fromEntries<string>([
        [system.modes[0]!.slug, token.value],
        ...system.modes.slice(1).flatMap((mode): Array<[string, string]> => {
          const value = token.modeValues.get(mode.slug);
          return value ? [[mode.slug, value]] : [];
        })
      ])
    : token.value;

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function renderFigTokensJson(system: FigDesignSystem): Record<string, unknown> {
  const family = (tokens: Array<{ name: string; value: string; usage: string }>) =>
    tokens.length > 0 ? { tokens } : undefined;
  return {
    name: system.title,
    color: {
      themes:
        system.modes.length > 1
          ? system.modes.map((mode) => ({ id: mode.slug, name: mode.name }))
          : [],
      tokens: system.colors.map((token) => ({
        name: `--${token.slug}`,
        value: colorValue(system, token),
        usage: [
          `${token.source === "style" ? "Color style" : "Color variable"} “${token.name}”`,
          token.uses > 0 ? plural(token.uses, "layer", "layers") : "",
          token.description
        ]
          .filter(Boolean)
          .join(" — ")
      }))
    },
    type: {
      families: Object.fromEntries<string>([
        ...(system.fonts.body ? [["font-body", fontStack(system.fonts.body)] as const] : []),
        ...(system.fonts.display
          ? [["font-display", fontStack(system.fonts.display)] as const]
          : [])
      ]),
      fonts: system.fonts.families.map((entry) => ({
        family: entry.family,
        weight: entry.weights.join(" "),
        file: ""
      })),
      groups: [
        {
          name: "Text styles",
          styles: system.textStyles.map((style) => ({
            name: style.name,
            family: style.family,
            fontSize: style.size === null ? "" : `${round(style.size)}px`,
            lineHeight: style.lineHeight,
            fontWeight: style.weight === null ? style.fontStyle : String(style.weight)
          }))
        }
      ]
    },
    radius: family([
      ...system.numbers
        .filter((token) => token.family === "radius")
        .map((token) => ({
          name: `--${numberName(token)}`,
          value: token.value,
          usage: token.name
        })),
      ...radiusSteps(system).map(([step, value]) => ({
        name: `--radius-${step}`,
        value,
        usage: value.startsWith("var(") ? "radius variable" : "most used corner radius"
      }))
    ]),
    spacing: family(
      system.numbers
        .filter((token) => token.family === "spacing")
        .map((token) => ({ name: `--${numberName(token)}`, value: token.value, usage: token.name }))
        .concat(
          system.spacing.map((value, i) => ({
            name: `--space-${i + 1}`,
            value: `${round(value)}px`,
            usage: "auto-layout gap or padding"
          }))
        )
    ),
    shadow: family(
      system.shadows.map((shadow, i) => ({
        name: shadow.slug ? `--shadow-${shadow.slug}` : `shadow ${i + 1}`,
        value: shadow.css,
        usage: shadow.slug
          ? `Effect style “${shadow.name}”`
          : plural(shadow.uses, "layer", "layers")
      }))
    ),
    grid: system.grid
      ? {
          tokens: [
            { name: "--grid-columns", value: String(system.grid.columns), usage: "layout grid" },
            {
              name: "--grid-gutter",
              value: `${round(system.grid.gutter)}px`,
              usage: "layout grid"
            },
            { name: "--grid-margin", value: `${round(system.grid.margin)}px`, usage: "layout grid" }
          ]
        }
      : undefined
  };
}

function renderReadme(
  system: FigDesignSystem,
  assets: Array<{ path: string; label: string }>
): string {
  const roleLines = FIG_ROLE_NAMES.flatMap((role) => {
    const value = system.roles[role];
    return value ? [`- \`--${role}\` → \`${value.value}\` — ${value.how}`] : [];
  });
  const sections = [
    `# ${system.title}`,
    "",
    `Imported from a Figma file, read locally: ${[
      plural(system.colors.length, "color token", "color tokens"),
      plural(system.textStyles.length, "text style", "text styles"),
      plural(system.shadows.filter((s) => s.slug).length, "effect style", "effect styles"),
      plural(system.pages.length, "page", "pages"),
      plural(system.components.length, "component", "components")
    ].join(
      ", "
    )}.${system.modes.length > 1 ? ` Modes: ${system.modes.map((m) => m.name).join(", ")}.` : ""}`,
    "",
    "`tokens.css` declares the file's styles and variables as custom properties. Roles the declared names do not fill are derived from how the file's layers use the colors:",
    "",
    ...(roleLines.length > 0
      ? roleLines
      : ["- (no layer uses a color the roles could be read from)"])
  ];
  if (system.pages.length > 0)
    sections.push("", "## Pages", "", ...system.pages.map((page) => `- ${page}`));
  if (system.components.length > 0) {
    sections.push(
      "",
      "## Figma components",
      "",
      ...system.components.map(
        (c) =>
          `- ${c.name}${c.page ? ` (${c.page})` : ""}${c.variants > 0 ? ` — ${plural(c.variants, "variant", "variants")}` : ""}${c.description ? ` — ${c.description}` : ""}`
      )
    );
  }
  if (assets.length > 0) {
    sections.push("", "## Assets", "", ...assets.map((a) => `- \`${a.path}\` — ${a.label}`));
  }
  return `${sections.join("\n")}\n`;
}

/** The files of a Figma design system, plus what the import could not carry over. */
export function renderFigDesignSystemFiles(system: FigDesignSystem): FigDesignSystemFiles {
  const files = new Map<string, Uint8Array>();
  const warnings: DesignWarning[] = [];
  const names = new SlugRegistry();
  const assets: Array<{ path: string; label: string }> = [];
  for (const image of system.images) {
    const extension = imageExtension(image.bytes);
    if (!extension) continue;
    const dir = image.inComponent ? "assets/logos" : "assets";
    const file = `${dir}/${names.take(image.name, "image")}.${extension}`;
    files.set(file, image.bytes);
    assets.push({
      path: file,
      label: `image “${image.name}”${image.inComponent ? " in a component" : ""}`
    });
  }
  if (system.thumbnail) files.set("preview/thumbnail.png", system.thumbnail);
  files.set("tokens.css", encoder.encode(renderFigTokensCss(system)));
  files.set(
    "tokens.json",
    encoder.encode(`${JSON.stringify(renderFigTokensJson(system), null, 2)}\n`)
  );
  files.set("README.md", encoder.encode(renderReadme(system, assets)));
  files.set(
    "design-system.json",
    encoder.encode(
      `${JSON.stringify({ layout: "files", title: system.title, source: "figma" }, null, 2)}\n`
    )
  );

  if (system.colors.length === 0) {
    warnings.push(designWarning("figma_no_colors"));
  }
  if (system.fonts.families.length > 0) {
    warnings.push(
      designWarning("figma_fonts_missing", {
        families: system.fonts.families.map((entry) => entry.family).join(", ")
      })
    );
  }
  return { title: system.title, files, warnings };
}
