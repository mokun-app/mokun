import { closeSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import path from "node:path";

import { MAX_DOCUMENT_SOURCE_BYTES } from "../tools/document/source-admission.js";
import { openZip } from "../tools/document/zip-read.js";
import { unescapeXml, OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import { withoutSlides } from "../tools/office-edit/pptx-template-master.js";
import { parseThemeScheme, type ThemeScheme } from "../tools/office-edit/template-theme.js";
import { DesignRefusalError, refuse } from "./design-error.js";
import { designWarning, type DesignWarning } from "./design-warning.js";
import type { DesignImportReporter } from "./design-system-import-progress.js";
import { readTemplateAssets } from "./design-system-office-assets.js";
import { readTemplateIcons, type TemplateIcons } from "./design-system-office-icons.js";
import { readTemplateStructure } from "./design-system-office-catalog.js";
import { officeComponentFiles } from "./design-system-office-components.js";
import { officeCatalog, officeReadme, officeTokens } from "./design-system-office-files.js";
import { readEmbeddedFonts } from "./design-system-office-embedded-fonts.js";
import { fontReport, planFonts } from "./design-system-office-fonts.js";
import { buildPalette } from "../tools/artifact/design-system-office-palette.js";
import { readColorUsage, slidePartsOf } from "./design-system-office-usage.js";
import { renderLayoutPictures, type RenderDeckPages } from "./design-system-office-render.js";
import { OFFICE_TEMPLATE_FILE } from "./project-office-template.js";
import { ICONS_FILE } from "./design-system-icons.js";
import { renderIconSheets, type RenderIconSheet } from "./design-system-icon-sheet.js";
import { SlugRegistry } from "./fig-slug.js";

/**
 * A company PowerPoint template (`.potx` / `.pptx`) as a design system kept as
 * files (`design-system/`):
 *
 * - `template/<file>` — the original package, byte for byte, or for a sample
 *   deck that package without its slides (and the media only they used): the
 *   PowerPoint export builds on its masters, layouts, theme and logos and drops
 *   template slides anyway;
 * - `office-template.json` — the layout catalog: slide size, and per layout its
 *   name, master, picture and placeholders with their resolved positions
 *   (`design-system-office-catalog.ts`);
 * - `layouts/NN-<slug>.png` — one picture per layout, when a renderer exists
 *   (`design-system-office-render.ts`);
 * - `assets/` — the pictures masters and layouts carry
 *   (`design-system-office-assets.ts`);
 * - `assets/icons/` + `icons.json` — the small vector pictures of the shown
 *   slides as an icon set, one-color ones tintable
 *   (`design-system-office-icons.ts`);
 * - `tokens.json` (its `tokens.css` comes from the importer), `README.md` and
 *   the `design-system.json` index — what `DESIGN.md` is composed from
 *   (`design-system-office-files.ts`); the colors are what the masters, layouts
 *   and slides paint, the theme scheme only where nothing is painted
 *   (`design-system-office-usage.ts` census, `design-system-office-palette.ts` roles).
 *
 * Told apart by content (a zip holding `ppt/presentation.xml`), never by file
 * name. The theme is read by `tools/office-edit/template-theme.ts`, the package
 * by `OoxmlPackage`.
 */

export interface OfficeImport {
  title: string;
  files: Map<string, Uint8Array>;
  warnings: DesignWarning[];
}

export interface OfficeImportDeps {
  /** Renders the scratch deck's pages; the default is the Office renderer chain. */
  render?: RenderDeckPages;
  /** Told when the slow part starts (the layout pictures). */
  report?: DesignImportReporter;
  /** Test seam — production renders in the render plane's browser. Renders the icon contact sheets; the default is the render plane's browser. */
  renderIconSheet?: RenderIconSheet;
}

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];
const PRESENTATION = "ppt/presentation.xml";
const encoder = new TextEncoder();

/** A zip that holds a presentation: told from the central directory's names alone. */
export async function isOfficePresentation(file: string): Promise<boolean> {
  const stat = statSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.size > MAX_DOCUMENT_SOURCE_BYTES) return false;
  const fd = openSync(file, "r");
  const head = Buffer.alloc(ZIP_MAGIC.length);
  try {
    readSync(fd, head, 0, head.length, 0);
  } finally {
    closeSync(fd);
  }
  if (!ZIP_MAGIC.every((byte, index) => head[index] === byte)) return false;
  const zip = await openZip(file, () => false);
  return zip.names.includes(PRESENTATION) && zip.names.includes("[Content_Types].xml");
}

/** A macro-enabled package declares it in its content types and carries a VBA project. */
export function isMacroEnabled(pkg: OoxmlPackage): boolean {
  return (
    /macroEnabled/i.test(pkg.text("[Content_Types].xml") ?? "") ||
    pkg.names().some((name) => /(?:^|\/)vbaProject\.bin$/i.test(name))
  );
}

const stem = (base: string): string => base.slice(0, base.length - path.extname(base).length);

/** The template's own title (`docProps/core.xml`), else the file name without its extension. */
export function titleOf(pkg: OoxmlPackage, base: string): string {
  const title = /<dc:title>([\s\S]*?)<\/dc:title>/.exec(pkg.text("docProps/core.xml") ?? "")?.[1];
  return (title ? unescapeXml(title).trim() : "") || stem(base);
}

/** The first master's theme (its own color map decides which slot is background and text). */
function themeOf(pkg: OoxmlPackage, themePart: string | null): ThemeScheme {
  const part =
    themePart ?? pkg.names().find((name) => /^ppt\/theme\/theme\d+\.xml$/.test(name)) ?? null;
  return parseThemeScheme(part ? (pkg.text(part) ?? "") : "");
}

const json = (value: unknown): Uint8Array => encoder.encode(`${JSON.stringify(value, null, 2)}\n`);

const iconSheetInput = (icons: TemplateIcons) => {
  const svg = new Map(icons.files.map((icon) => [icon.path, new TextDecoder().decode(icon.bytes)]));
  return { entries: icons.index, svgOf: (file: string) => svg.get(file) };
};

/** A sample deck's package with its masters, layouts and theme only. */
async function templateWithoutSlides(original: Uint8Array): Promise<Uint8Array> {
  const pkg = await OoxmlPackage.open(original);
  withoutSlides(pkg);
  return new Uint8Array(pkg.toBuffer());
}

/** The package and its layouts; refused for a macro file and for one without layouts. */
async function openTemplate(original: Uint8Array) {
  const pkg = await OoxmlPackage.open(original);
  if (isMacroEnabled(pkg)) throw new DesignRefusalError(refuse("import_unsupported"));
  const structure = readTemplateStructure(pkg);
  if (structure.layouts.length === 0) {
    throw new DesignRefusalError(
      refuse("import_failed", { detail: "the template has no slide layouts" })
    );
  }
  return { pkg, structure };
}

/** Writes the rendered layout pictures under `layouts/`; returns each one's path by layout index. */
function addLayoutPictures(
  files: Map<string, Uint8Array>,
  layouts: ReturnType<typeof readTemplateStructure>["layouts"],
  rendered: ReadonlyMap<number, Uint8Array>
): Map<number, string> {
  const names = new SlugRegistry();
  const pictures = new Map<number, string>();
  for (const [index, layout] of layouts.entries()) {
    const png = rendered.get(index);
    if (!png) continue;
    const picture = `layouts/${String(index + 1).padStart(2, "0")}-${names.take(layout.name, "layout")}.png`;
    pictures.set(index, picture);
    files.set(picture, png);
  }
  return pictures;
}

/** Read a `.potx` / `.pptx` as design-system files (`design-system/`), with what could not carry over. */
export async function readOfficeImport(
  file: string,
  deps: OfficeImportDeps = {}
): Promise<OfficeImport> {
  const base = path.basename(file);
  const original = new Uint8Array(readFileSync(file));
  const { pkg, structure } = await openTemplate(original);
  const title = titleOf(pkg, base);
  const scheme = themeOf(pkg, structure.masters[0]?.themePart ?? null);
  const usage = readColorUsage(pkg, structure);
  const palette = buildPalette(scheme, structure.masters[0]?.colorMap ?? {}, usage);
  const fontPlan = planFonts(scheme, usage.typefaces);
  const embedded = readEmbeddedFonts(pkg);
  const icons = readTemplateIcons(pkg, structure, palette.tokens);
  const assets = readTemplateAssets(pkg, structure, icons.claimed);
  deps.report?.phase("rendering_layouts");
  const rendered = await renderLayoutPictures(original, structure.layouts, deps.render);
  const components = await officeComponentFiles({
    pkg,
    original,
    structure,
    tokens: palette.tokens,
    fonts: { display: scheme.headingFont, body: scheme.bodyFont },
    icons,
    assets,
    ...(deps.render ? { render: deps.render } : {}),
    progress: (fraction) => deps.report?.phase("rendering_layouts", fraction)
  });

  const files = new Map<string, Uint8Array>();
  const templatePath = `template/${base}`;
  const sampleSlides = slidePartsOf(pkg, 1).length > 0;
  files.set(templatePath, sampleSlides ? await templateWithoutSlides(original) : original);
  const pictures = addLayoutPictures(files, structure.layouts, rendered.pictures);
  for (const asset of assets) files.set(asset.path, asset.bytes);
  for (const icon of icons.files) files.set(icon.path, icon.bytes);
  const sheets = await renderIconSheets(iconSheetInput(icons), deps.renderIconSheet);
  for (const sheet of sheets.files) files.set(sheet.path, sheet.bytes);
  if (icons.index.length > 0) files.set(ICONS_FILE, json(icons.index));
  for (const [rel, bytes] of components.files) files.set(rel, bytes);
  for (const [rel, bytes] of embedded.files) files.set(rel, bytes);

  const warnings = [
    ...(rendered.warning ? [rendered.warning] : []),
    ...icons.warnings,
    ...sheets.warnings,
    ...components.warnings,
    ...embedded.warnings,
    ...(assets.some((asset) => asset.vector) ? [designWarning("vector_pictures")] : [])
  ];
  files.set("tokens.json", json(officeTokens(title, palette, fontPlan, embedded.faces)));
  files.set(
    OFFICE_TEMPLATE_FILE,
    json(officeCatalog({ source: templatePath, structure, pictures }))
  );
  files.set(
    "README.md",
    encoder.encode(
      officeReadme({
        title,
        templatePath,
        templateSlimmed: sampleSlides,
        scheme,
        palette,
        structure,
        assets,
        icons: icons.index,
        components: components.index,
        fonts: fontReport(fontPlan, embedded),
        warnings: warnings.map((warning) => warning.text)
      })
    )
  );
  files.set("design-system.json", json({ layout: "files", title, source: "powerpoint" }));
  return { title, files, warnings };
}
