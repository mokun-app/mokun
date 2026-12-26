import type { ThemeScheme } from "../tools/office-edit/template-theme.js";
import type { TemplateAsset } from "./design-system-office-assets.js";
import type { TemplateStructure } from "./design-system-office-catalog.js";
import { paletteLines, type Palette } from "../tools/artifact/design-system-office-palette.js";
import {
  COMPONENTS_FILE,
  componentsByLayout,
  type ComponentEntry
} from "./design-system-components.js";
import { componentItem, filePatterns } from "./design-system-component-summary.js";
import { bySection, entryText, NO_SECTION } from "./design-system-component-listing.js";
import { ICONS_FILE, type IconEntry } from "./design-system-icons.js";
import type { EmbeddedFace } from "./design-system-office-embedded-fonts.js";
import type { OfficeFontPlan, OfficeFontReport } from "./design-system-office-fonts.js";
import { OFFICE_TEMPLATE_FILE } from "./project-office-template.js";

/**
 * The texts of an imported PowerPoint template: `tokens.json` (the list-shaped
 * token format of `design-system-tokens.ts`; its `tokens.css` is written by the
 * importer's existing pass), the layout catalog `office-template.json`, and the
 * `README.md` that becomes `DESIGN.md`'s head.
 */

/** @provenance external */
const EMU_PER_INCH = 914_400;

/**
 * `tokens.json`: the template's colors (`design-system-office-palette.ts`), its
 * heading / body font stacks (`design-system-office-fonts.ts`) and the font
 * files its package embeds (`design-system-office-embedded-fonts.ts`).
 */
export function officeTokens(
  title: string,
  palette: Palette,
  fontPlan: OfficeFontPlan,
  embedded: readonly EmbeddedFace[]
): Record<string, unknown> {
  const families = Object.fromEntries(
    fontPlan.roles.map((role) => [`font-${role.role}`, role.stack])
  );
  const withFile = new Set(embedded.map((face) => face.family.toLowerCase()));
  const named = [...new Set(fontPlan.roles.flatMap((role) => [role.theme, role.used]))].flatMap(
    (family) =>
      family && !withFile.has(family.toLowerCase()) ? [{ family, weight: "", file: "" }] : []
  );
  const fonts = [
    ...named,
    ...embedded.map(({ family, weight, style, file }) => ({ family, weight, style, file }))
  ];
  return {
    name: title,
    color: { themes: [], tokens: palette.tokens },
    ...(fonts.length > 0 ? { type: { families, fonts, groups: [] } } : {})
  };
}

export interface OfficeCatalogInput {
  source: string;
  structure: TemplateStructure;
  /** 0-based layout index → picture path. */
  pictures: ReadonlyMap<number, string>;
}

/** `office-template.json`: the layout catalog later steps (the PowerPoint export) read. */
export function officeCatalog(input: OfficeCatalogInput): Record<string, unknown> {
  const { structure } = input;
  return {
    source: input.source,
    slideSize: structure.slideSize,
    layouts: structure.layouts.map((layout, index) => ({
      name: layout.name,
      master: layout.master,
      ...(input.pictures.has(index) ? { picture: input.pictures.get(index) } : {}),
      placeholders: layout.placeholders
    }))
  };
}

export interface OfficeReadmeInput {
  title: string;
  templatePath: string;
  /** The stored template is the sample deck without its slides. */
  templateSlimmed?: boolean;
  scheme: ThemeScheme;
  palette: Palette;
  structure: TemplateStructure;
  assets: readonly TemplateAsset[];
  icons: readonly IconEntry[];
  /** The slides of a sample deck as components (`design-system-office-components.ts`). */
  components?: readonly ComponentEntry[];
  fonts: OfficeFontReport;
  warnings: readonly string[];
}

const plain = (text: string): string => text.replace(/[`\r\n]+/g, " ").trim();
const inches = (emu: number): string => String(Math.round((emu / EMU_PER_INCH) * 100) / 100);

/**
 * The layouts' exact names (`data-layout` takes them as written), each with the
 * components built on it; the catalog holds the rest.
 */
function layoutSection({ structure, components }: OfficeReadmeInput): string[] {
  const built = new Map(componentsByLayout(components ?? []));
  const names = [...new Set(structure.layouts.map((layout) => layout.name))];
  return [
    "## Slide layouts",
    "",
    ...names.map((name) => {
      const ids = built.get(name);
      return `- ${JSON.stringify(name)}${ids ? ` → ${ids.join(", ")}` : ""}`;
    }),
    "",
    `\`${OFFICE_TEMPLATE_FILE}\` lists every layout's placeholders (type, idx, position in percent of the slide) and its picture under \`layouts/\`.`,
    ""
  ];
}

const list = (names: readonly string[]): string => names.map(plain).join(", ");

/** What the fonts note says about each role: the theme font, and a typeface the slides set widely. */
function fontIntro({ roles }: OfficeFontReport): string {
  const themes = roles.flatMap((role) =>
    role.theme
      ? [`${plain(role.theme)} (${role.role === "display" ? "headings" : "body text"})`]
      : []
  );
  const used = roles.flatMap((role) =>
    role.used
      ? [
          `The slides also set ${plain(role.used)} widely for ${role.role === "display" ? "headings" : "body text"}, so it follows ${role.theme ? plain(role.theme) : "the theme font"} in the \`--font-${role.role}\` stack.`
        ]
      : []
  );
  return [themes.length > 0 ? `The theme uses ${themes.join(" and ")}.` : "", ...used]
    .filter(Boolean)
    .join(" ");
}

function fontSection({ fonts }: OfficeReadmeInput): string[] {
  const bullets = [
    fonts.bundled.length > 0
      ? `- **Bundled:** ${list(fonts.bundled)} — extracted from the fonts the package embeds (only a font whose own license allows installing it is extracted), written to \`fonts/\` and declared in \`tokens.css\`.`
      : null,
    fonts.withheld.length > 0
      ? `- **Embedded, not extracted:** ${list(fonts.withheld)} — see the import notes.`
      : null,
    fonts.substitutes.length > 0
      ? `- **Open stand-ins:** ${fonts.substitutes.map((entry) => `${plain(entry.family)} → ${plain(entry.substitute)}`).join(", ")} — metric-compatible open fonts (same text widths); each stands right after its family in the stack and is downloaded from Google Fonts when the first page is written.`
      : null,
    fonts.named.length > 0
      ? `- **Referenced by name only:** ${list(fonts.named)} — not embedded and without an open stand-in: a family Google Fonts serves under an open license is downloaded when the first page is written; any other is declared as an installed font (\`src: local()\`, no file is copied), so a machine that has it shows it and the stack falls on to the next family otherwise.`
      : null
  ].filter((line): line is string => line !== null);
  const intro = fontIntro(fonts);
  return [
    "## Fonts",
    "",
    ...(intro ? [intro, ""] : []),
    ...(bullets.length > 0 ? bullets : ["No font files are bundled."])
  ];
}

function assetSection(assets: readonly TemplateAsset[]): string[] {
  if (assets.length === 0) return [];
  return [
    "## Assets",
    "",
    ...assets.map(
      (asset) =>
        `- \`${asset.path}\` — picture on ${asset.owner}${asset.vector ? " (EMF/WMF vector: kept, but not usable in HTML)" : ""}`
    ),
    ""
  ];
}

function iconSection(icons: readonly IconEntry[]): string[] {
  if (icons.length === 0) return [];
  const tinted = icons.filter((icon) => icon.monochrome).length;
  return [
    "## Icons",
    "",
    `${icons.length} ${icons.length === 1 ? "icon" : "icons"} from the template's slides as SVG files in \`assets/icons/\`; \`${ICONS_FILE}\` lists each with its \`name\`, \`file\`, other names (\`aliases\`), how often the template uses it and, for a one-color icon, its original color and the color token with that value. Use these before any other icon set.`,
    "",
    tinted > 0
      ? `${tinted} of them are drawn in one color and use \`currentColor\`: the page's \`color\` sets it. Put the SVG markup inline in the page (read the file) and set \`color\` on it or its parent, for example \`color: var(--accent)\`. An \`<img src="design-system/assets/icons/<name>.svg">\` shows a one-color icon in black; to tint a linked file, use it as a CSS \`mask-image\` over a \`background: currentColor\` box (one \`url()\`, \`no-repeat\`, \`contain\` or \`cover\`: a PowerPoint export then keeps it a vector).`
      : "None is drawn in one color: they keep their own colors, inline or as an `<img>`.",
    ""
  ];
}

function componentSection(components: readonly ComponentEntry[]): string[] {
  const first = components[0];
  if (!first) return [];
  const groups = bySection(components.map(componentItem));
  const grouped = groups.length > 1 || groups[0]?.[0] !== NO_SECTION;
  const { htmlPattern, picturePattern } = filePatterns(first);
  const files = [
    ...(htmlPattern ? [`its snippet is \`${htmlPattern}\``] : []),
    ...(picturePattern ? [`its picture \`${picturePattern}\``] : [])
  ];
  const lines = [
    "## Components",
    "",
    `${components.length} ${components.length === 1 ? "slide" : "slides"} of the sample deck as components: each has an HTML snippet on the 1920 × 1080 deck stage (exact geometry; colors and fonts as this system's variables, icons and logos linked from this system; an icon slot of a snippet takes the path of another file of \`assets/icons/\`) and, where a renderer was available, a picture of the original slide${files.length > 0 ? `; for each id below ${files.join(", ")}` : ""}. \`${COMPONENTS_FILE}\` lists them in deck order with title, section, layout and what each holds. To use one in a deck, copy its snippet into a slide and replace its content; for any other medium take the look — colors, type sizes, radii, icon treatment — not the slide positions.`,
    ""
  ];
  for (const [name, items] of groups) {
    if (grouped) lines.push(`### ${plain(name)}`, "");
    lines.push(...items.map((item) => `- ${entryText(item)}`), "");
  }
  return lines;
}

/** `README.md`: the template's summary, layouts, fonts, assets and import notes. */
export function officeReadme(input: OfficeReadmeInput): string {
  const { structure, scheme } = input;
  const { widthEmu, heightEmu } = structure.slideSize;
  const masters = structure.masters.length;
  const lines = [
    `# ${input.title}`,
    "",
    `PowerPoint template with ${structure.layouts.length} slide ${structure.layouts.length === 1 ? "layout" : "layouts"} on ${masters} ${masters === 1 ? "master" : "masters"}, ${inches(widthEmu)} × ${inches(heightEmu)} in${scheme.name ? `, theme “${plain(scheme.name)}”` : ""}. Its colors and fonts are the tokens below.`,
    "",
    `\`${input.templatePath}\` is ${input.templateSlimmed ? "the original template without its sample slides" : "the original template, unchanged"}: the PowerPoint export builds new decks on its masters, layouts, theme and logos.`,
    "",
    ...layoutSection(input),
    ...assetSection(input.assets),
    ...iconSection(input.icons),
    ...componentSection(input.components ?? []),
    ...paletteLines(input.palette),
    ...fontSection(input)
  ];
  if (input.warnings.length > 0) {
    lines.push("", "## Import notes", "", ...input.warnings.map((warning) => `- ${warning}`));
  }
  return `${lines.join("\n")}\n`;
}
