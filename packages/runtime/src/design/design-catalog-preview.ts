/**
 * Previews of the Design tab's start-page catalog: a template
 * tile shows its pack template's `example.html` rendered, a design-system card
 * shows a specimen the runtime draws from the system's tokens — its name in
 * its display font, the palette, a type sample and a button. Rendered on
 * request through the one raster owner (`rasterizeHtml`) and cached on disk
 * like project covers (`design-cover.ts`). A picture is content-addressed: its
 * key hashes exactly what the picture is drawn from (the page, the files it
 * loads, the viewer's language, the render profile), never a modification time
 * or the pack version, so an app update or reinstall redraws only what changed.
 * A tile is a still: every page is drawn under `prefers-reduced-motion: reduce`,
 * which a motion page answers with its composed final frame, and a template's
 * `vendor/` scripts are served from the folders its skill copies them from at
 * use time (`templateSource`).
 * A template tile can be drawn in a design system (`system`): the page links the
 * system's stylesheet as a design page does and the system's folder is served as
 * its `design-system/`; the key then also hashes that stylesheet and what it loads.
 * The pack may ship finished pictures under `previews/` (`design-pack-previews.ts`);
 * they answer first, by the same keys.
 */

import { readFileSync, statSync } from "node:fs";
import path from "node:path";

import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import {
  PROJECT_DESIGN_SYSTEM_DIR,
  readDesignPackCatalog,
  type DesignPackSystem
} from "./design-pack.js";
import { resolveDesignPackDir } from "../utils/design-pack-dir.js";
import type { DesignThemePalette } from "./design-system-theme-types.js";
import { readDesignSystemFolderTheme } from "./design-system-theme-source.js";
import { designSystemLibraryDir, readDesignSystemLibraryEntry } from "./design-system-library.js";
import { assetDigests, contentKey, sha256 } from "../tools/artifact/design-content-key.js";
import type { ArtifactMount } from "../tools/browser-verify/served-files.js";
import { designStrings, resolveDesignLocale } from "./design-locale-strings.js";
import { isBalancedCssValue, isSafeCssPiece } from "../tools/chart/design-css-value.js";
import { VENDOR_PREFIX, vendorSourceDirs } from "./design-page-vendor.js";
import { previewSystemFiles, type PreviewSystemFiles } from "./design-catalog-preview-system.js";
import { linkSystemStylesheet } from "./design-system-page-link.js";
import {
  DESIGN_FONT_WAIT_MS,
  neededFontFamilies,
  stylesheetFontFaces,
  type FontFetch,
  type StylesheetFonts
} from "./design-system-fonts.js";
import { withDeadline } from "../utils/deadline.js";

export type DesignCatalogPreviewKind = "template" | "system";

/** Desktop viewport like covers, stored at half size — a tile at 2×. */
const PREVIEW_VIEWPORT = { width: 1280, height: 800 };
// @provenance design stored at half size, a tile at 2×
const PREVIEW_SCALE = 0.5;
/** @provenance design JPEG quality of a stored tile (a 640 px picture, shown at tile size). */
const PREVIEW_QUALITY = 75;
/** What the raster does to a page: a change here redraws every picture. */
const RENDER_PROFILE = `${PREVIEW_VIEWPORT.width}x${PREVIEW_VIEWPORT.height}@${PREVIEW_SCALE}q${PREVIEW_QUALITY}:still`;
const CACHE_DIR = "design-catalog-previews";
/** Finished pictures a pack ships beside its catalog (`design-pack-previews.ts`). */
export const DESIGN_PACK_PREVIEWS_DIR = "previews";
const PACK_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;

export type Raster = (
  html: string,
  options: {
    width: number;
    height: number;
    scale: number;
    type: "jpeg";
    quality: number;
    baseDir: string;
    mounts?: readonly ArtifactMount[];
    reducedMotion?: boolean;
  }
) => Promise<Buffer | null>;

const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * A CSS value from a token file, kept out of the surrounding rule: it cannot
 * close the rule or the style element, and its quotes close (a font stack
 * names its families in quotes).
 */
const cssValue = (value: string | undefined): string | undefined =>
  value && isSafeCssPiece(value) && isBalancedCssValue(value) ? value.trim() : undefined;

/** The specimen card of one system: plain HTML, the system's own stylesheet first. */
export function designSystemSpecimenHtml(input: {
  system: Pick<DesignPackSystem, "title" | "summary" | "swatches">;
  palette: DesignThemePalette;
  fonts: { body?: string; display?: string; mono?: string };
  radius?: string;
  /** The system's token stylesheet (its `@font-face` rules load fonts beside it). */
  stylesheet?: string;
  /** `@font-face` rules for the families the stylesheet names without a file (`stylesheetFontFaces`). */
  fontFaces?: string;
  /** The button's label, in the viewer's language (`design-locale-strings.ts`). */
  buttonLabel?: string;
}): string {
  const { palette, fonts, system } = input;
  const swatch = (index: number): string | undefined => system.swatches[index];
  const bg = cssValue(palette.bg) ?? "#ffffff";
  const fg = cssValue(palette.fg) ?? "#111111";
  const accent = cssValue(palette.accent) ?? swatch(0) ?? fg;
  const strip = [
    ...new Set(
      [
        palette.bg,
        palette.surface,
        palette.fg,
        palette.accent,
        palette.success,
        palette.warn,
        palette.danger,
        ...system.swatches
      ]
        .map(cssValue)
        .filter((value): value is string => Boolean(value))
    )
  ].slice(0, 8);
  const display = cssValue(fonts.display) ?? cssValue(fonts.body) ?? "Georgia, serif";
  const body = cssValue(fonts.body) ?? "system-ui, sans-serif";
  const radius = cssValue(input.radius) ?? "8px";
  return `<!doctype html><html><head><meta charset="utf-8">
<style>${[input.fontFaces, input.stylesheet]
    .filter(Boolean)
    .join("\n")
    .replace(/<\/style/gi, "<\\/style")}</style>
<style>
  html, body { margin: 0; height: 100%; }
  body { background: ${bg}; color: ${fg}; font-family: ${body}; }
  .card { box-sizing: border-box; height: 100%; padding: 72px 80px; display: flex; flex-direction: column; gap: 36px; }
  h1 { margin: 0; font-family: ${display}; font-size: 104px; line-height: 1.02; letter-spacing: -0.02em; font-weight: 600;
       overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
  .summary { margin: 0; font-size: 26px; line-height: 1.4; color: ${cssValue(palette.muted) ?? fg}; max-width: 980px;
       overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
  .strip { display: flex; height: 120px; border-radius: ${radius}; overflow: hidden;
       border: 1px solid ${cssValue(palette.border) ?? "rgba(0,0,0,.12)"}; }
  .strip span { flex: 1; }
  .row { margin-top: auto; display: flex; align-items: center; gap: 40px; }
  .aa { font-family: ${display}; font-size: 120px; line-height: 1; }
  .type { display: flex; flex-direction: column; gap: 8px; font-size: 28px; }
  .type .mono { font-family: ${cssValue(fonts.mono) ?? "ui-monospace, monospace"}; font-size: 22px; opacity: .8; }
  .button { margin-left: auto; padding: 22px 44px; border-radius: ${radius}; background: ${accent};
       color: ${cssValue(palette["accent-on"]) ?? bg}; font-size: 28px; font-weight: 600; }
</style></head><body><div class="card">
<h1>${escapeHtml(system.title)}</h1>
${system.summary ? `<p class="summary">${escapeHtml(system.summary)}</p>` : ""}
<div class="strip">${strip.map((color) => `<span style="background:${color}"></span>`).join("")}</div>
<div class="row"><div class="aa">Aa</div>
<div class="type"><div>ABCDEFGHIJKLM abcdefghijklm</div><div class="mono">0123456789 {}[]()</div></div>
<div class="button">${escapeHtml(input.buttonLabel ?? designStrings().specimenButton)} →</div></div>
</div></body></html>`;
}

interface PreviewSource {
  key: string;
  baseDir: string;
  /** Folders served under a prefix of the page's own, beside `baseDir`. */
  mounts?: readonly ArtifactMount[];
  /** The page, with the font rules `fonts` resolved (empty when the source has none). */
  html: (fontFaces: string) => string | null;
  /** The font rules of a page that carries only a tokens stylesheet. */
  fonts?: (options: FontOptions) => Promise<StylesheetFonts>;
}

interface FontOptions {
  fetch?: FontFetch;
  cacheDir?: string;
  packDir?: string | null;
}

function templateSource(
  id: string,
  packDir: string | null,
  system: PreviewSystemFiles | null
): PreviewSource | null {
  if (!packDir) return null;
  const template = readDesignPackCatalog(packDir).templates.find((entry) => entry.id === id);
  if (!template?.example) return null;
  const file = path.join(packDir, "skills", template.skill, ...template.example.split("/"));
  const inside = path.relative(path.join(packDir, "skills"), file);
  if (inside.startsWith("..") || path.isAbsolute(inside)) return null;
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return null;
  const baseDir = path.dirname(file);
  // The folders the skill's use steps copy `vendor/` from, so the page's scripts load as they do in a project.
  const skillDir = path.join(packDir, "skills", template.skill);
  const mounts: ArtifactMount[] = [
    { prefix: VENDOR_PREFIX, dirs: vendorSourceDirs(skillDir) },
    ...(system ? [{ prefix: `${PROJECT_DESIGN_SYSTEM_DIR}/`, dirs: [system.dir] }] : [])
  ];
  return {
    key: contentKey([
      RENDER_PROFILE,
      "template",
      ...assetDigests(file, baseDir, mounts),
      ...(system
        ? [
            "system",
            ...assetDigests(path.join(system.dir, system.sheet), system.dir),
            ...neededFontFamilies(system.css).map((family) => `font=${family}`)
          ]
        : [])
    ]),
    baseDir,
    mounts,
    html: (fontFaces) => {
      try {
        const page = readFileSync(file, "utf8");
        return system ? linkSystemStylesheet(page, system.sheet, fontFaces) : page;
      } catch (error) {
        noteSuppressedError("design-catalog-preview.read-example", error, "probe");
        return null;
      }
    },
    ...(system ? { fonts: (options) => stylesheetFontFaces(system.css, options) } : {})
  };
}

function systemSource(
  id: string,
  packDir: string | null,
  libraryDir: string | null,
  locale: string
): PreviewSource | null {
  const packSystem = packDir
    ? readDesignPackCatalog(packDir).designSystems.find((entry) => entry.id === id)
    : undefined;
  const librarySystem =
    !packSystem && libraryDir ? readDesignSystemLibraryEntry(libraryDir, id) : null;
  const system = packSystem ?? librarySystem;
  const root = packSystem
    ? path.join(packDir!, "design-systems", id)
    : librarySystem
      ? path.join(libraryDir!, id)
      : null;
  if (!system || !root) return null;
  const theme = readDesignSystemFolderTheme(root);
  const sheetFile = theme?.source.endsWith(".css") ? path.join(root, theme.source) : null;
  let stylesheet: string | undefined;
  try {
    stylesheet = sheetFile ? readFileSync(sheetFile, "utf8") : undefined;
  } catch (error) {
    noteSuppressedError("design-catalog-preview.read-stylesheet", error, "probe");
  }
  const specimen = (fontFaces: string): string =>
    designSystemSpecimenHtml({
      system,
      palette: theme?.palettes[0] ?? {},
      fonts: theme?.fonts ?? {},
      ...(theme?.radii.md ? { radius: theme.radii.md } : {}),
      ...(stylesheet ? { stylesheet } : {}),
      fontFaces,
      buttonLabel: designStrings(locale).specimenButton
    });
  const baseDir = sheetFile ? path.dirname(sheetFile) : root;
  return {
    // The page carries the title, summary, palette, stylesheet text and the
    // language's button label; the files beside the stylesheet load apart, and
    // the font rules the stylesheet lacks are keyed by the families they serve.
    key: contentKey([
      RENDER_PROFILE,
      "system",
      sha256(specimen("")),
      ...(sheetFile ? assetDigests(sheetFile, baseDir) : []),
      ...(stylesheet ? neededFontFamilies(stylesheet).map((family) => `font=${family}`) : [])
    ]),
    baseDir,
    html: specimen,
    ...(stylesheet ? { fonts: (options) => stylesheetFontFaces(stylesheet, options) } : {})
  };
}

function readCached(dir: string, name: string, key: string): Buffer | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path.join(dir, `${name}.json`), "utf8"));
    if (!isRecord(parsed) || parsed.key !== key) return null;
    return readFileSync(path.join(dir, `${name}.jpg`));
  } catch (error) {
    noteSuppressedError("design-catalog-preview.read-cache", error, "probe");
    return null;
  }
}

function writeCached(dir: string, name: string, key: string, jpeg: Buffer): void {
  try {
    writeFileAtomic(path.join(dir, `${name}.jpg`), jpeg, { durable: false });
    writeFileAtomic(path.join(dir, `${name}.json`), JSON.stringify({ key }), { durable: false });
  } catch (error) {
    noteSuppressedError("design-catalog-preview.write-cache", error, "best-effort");
  }
}

/** The cache file name of a picture: a system's specimen is worded per language, a template tile named per system. */
export function designCatalogPreviewName(input: {
  kind: DesignCatalogPreviewKind;
  id: string;
  locale?: string;
  /** The system a template tile is drawn in. */
  system?: string;
}): string {
  if (input.kind === "system") {
    return `system-${input.id}-${resolveDesignLocale(input.locale)}`;
  }
  return input.system ? `template-${input.id}-in-${input.system}` : `template-${input.id}`;
}

/** Renders in flight by picture, so two asks for one card draw it once. */
const rendering = new Map<string, Promise<string | null>>();

async function renderPreview(
  source: PreviewSource,
  cacheDir: string | null,
  name: string,
  options: { raster?: Raster; fonts: FontOptions }
): Promise<string | null> {
  // A bounded wait, fail open like a page write: a slow source costs this picture its fonts, the next ask finds them cached.
  const fonts = source.fonts
    ? await withDeadline(source.fonts(options.fonts), DESIGN_FONT_WAIT_MS, null)
    : null;
  const html = source.html(fonts?.css ?? "");
  if (html === null) return null;
  const render: Raster =
    options.raster ?? (await import("../tools/browser-verify/render-export.js")).rasterizeHtml;
  const jpeg = await render(html, {
    ...PREVIEW_VIEWPORT,
    scale: PREVIEW_SCALE,
    type: "jpeg",
    quality: PREVIEW_QUALITY,
    baseDir: source.baseDir,
    reducedMotion: true,
    ...(source.mounts ? { mounts: source.mounts } : {})
  });
  if (!jpeg) return null;
  // A picture drawn without the fonts a source could not deliver is shown, never kept under the key of the finished one.
  const unfinished = source.fonts !== undefined && fonts?.complete !== true;
  if (cacheDir && !unfinished) writeCached(cacheDir, name, source.key, jpeg);
  return jpeg.toString("base64");
}

/**
 * A catalog entry's preview as base64 JPEG; null for an unknown id, a template
 * without an example, or without Chromium. `configDir` holds the cache and the
 * design-system library. `locale` (the client's, BCP-47) words a specimen's
 * button; English when absent or not carried. `system` (pack or library id)
 * draws a template tile in that design system; a system that is unknown or has
 * no stylesheet leaves the plain tile. A picture the pack ships or the cache
 * holds under the entry's current key is returned as it is.
 */
export async function designCatalogPreview(
  input: { kind: DesignCatalogPreviewKind; id: string; locale?: string; system?: string },
  options: {
    configDir?: string;
    packDir?: string | null;
    raster?: Raster;
    /** Where a system's missing font files come from; the network by default. */
    fontFetch?: FontFetch;
  } = {}
): Promise<string | null> {
  if (!PACK_ID.test(input.id)) return null;
  const packDir = options.packDir === undefined ? resolveDesignPackDir() : options.packDir;
  const libraryDir = options.configDir ? designSystemLibraryDir(options.configDir) : null;
  const locale = resolveDesignLocale(input.locale);
  const system =
    input.kind === "template" && input.system && PACK_ID.test(input.system)
      ? previewSystemFiles(input.system, packDir, libraryDir)
      : null;
  const source =
    input.kind === "template"
      ? templateSource(input.id, packDir, system)
      : systemSource(input.id, packDir, libraryDir, locale);
  if (!source) return null;
  const cacheDir = options.configDir ? path.join(options.configDir, CACHE_DIR) : null;
  const name = designCatalogPreviewName({
    kind: input.kind,
    id: input.id,
    locale,
    ...(system && input.system ? { system: input.system } : {})
  });
  const shippedDir = packDir ? path.join(packDir, DESIGN_PACK_PREVIEWS_DIR) : null;
  for (const dir of [shippedDir, cacheDir]) {
    const stored = dir ? readCached(dir, name, source.key) : null;
    if (stored) return stored.toString("base64");
  }
  const slot = `${cacheDir ?? ""}\0${name}\0${source.key}`;
  const running = rendering.get(slot);
  if (running) return running;
  const fonts: FontOptions = {
    packDir,
    ...(options.configDir ? { cacheDir: path.join(options.configDir, "design-fonts") } : {}),
    ...(options.fontFetch ? { fetch: options.fontFetch } : {})
  };
  const job = renderPreview(source, cacheDir, name, {
    fonts,
    ...(options.raster ? { raster: options.raster } : {})
  }).finally(() => rendering.delete(slot));
  rendering.set(slot, job);
  return job;
}

/**
 * Draws one entry's picture now so its card finds it ready — a design system
 * right after its import. Never throws; true when a picture is stored.
 */
export async function warmDesignCatalogPreview(
  input: { kind: DesignCatalogPreviewKind; id: string; locale?: string },
  options: Parameters<typeof designCatalogPreview>[1] = {}
): Promise<boolean> {
  try {
    return (await designCatalogPreview(input, options)) !== null;
  } catch (error) {
    noteSuppressedError("design-catalog-preview.warm", error, "best-effort");
    return false;
  }
}
