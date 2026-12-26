import { designWarning, type DesignWarning } from "./design-warning.js";
import { FIG_ROLE_NAMES, type FigDesignSystem } from "./fig-design-system.js";
import type { FigColorToken } from "./fig-design-system-declared.js";
import { fontStack, numberName, radiusSteps, renderFigTokensCss } from "./fig-design-system-css.js";
import { round } from "../tools/artifact/fig-nodes.js";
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

function typeSection(system: FigDesignSystem) {
  return {
    families: Object.fromEntries<string>([
      ...(system.fonts.body ? [["font-body", fontStack(system.fonts.body)] as const] : []),
      ...(system.fonts.display ? [["font-display", fontStack(system.fonts.display)] as const] : [])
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
  };
}

function gridSection(system: FigDesignSystem) {
  return system.grid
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
    : undefined;
}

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
    type: typeSection(system),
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
    grid: gridSection(system)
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
