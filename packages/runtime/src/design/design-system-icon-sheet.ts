import { rasterizeHtml } from "../tools/browser-verify/render-export.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { relativeLuminance } from "../utils/srgb-color.js";
import { iconSheetFile, type IconEntry } from "./design-system-icons.js";
import { designWarning, type DesignWarning } from "./design-warning.js";
import { escapeHtml } from "./office-slide-html/html.js";

/**
 * Contact sheets of a design system's icon set: pictures of the icons in a
 * grid, each on a tile with its `name` beneath, so a model that cannot tell a
 * drawing from a name like `graphic-98` can pick by look. An icon is drawn in
 * the color its source painted it in; a tile is white, except for icons that
 * are all near-white, which sit on a mid-grey one so they show. The grid has
 * bounded columns and rows; more icons make more sheets
 * (`icons-1.png`, `icons-2.png`, …, `design-system-icons.ts` finds them again).
 * The page goes through the one HTML → PNG path (`rasterizeHtml`); without a
 * browser the system has no sheets and the import says so.
 */

/**
 * Tiles per row of a sheet: 8 tiles of 192 px make a picture a vision model
 * reads without downscaling its names.
 * @provenance cap
 */
export const SHEET_COLUMNS = 8;
/**
 * Rows per sheet.
 * @provenance cap
 */
export const SHEET_ROWS = 6;
/**
 * Sheets per system; a set beyond them is a picture library whose rest stays
 * in `icons.json` by name.
 * @provenance cap
 */
export const MAX_SHEETS = 10;
/**
 * Tile geometry in px: room for a 88 px drawing and a two-line name of the
 * longest slugs (`content-placeholder-111`).
 * @provenance design
 */
const TILE = { width: 192, height: 168, glyph: 88, gap: 8, margin: 12 } as const;
/**
 * Relative luminance from which a color needs the grey tile.
 * @provenance design
 */
const LIGHT_LUMINANCE = 0.85;

export interface IconSheetViewport {
  width: number;
  height: number;
}

/** Renders a page to a PNG; null when no browser is available. */
export type RenderIconSheet = (
  html: string,
  viewport: IconSheetViewport
) => Promise<Uint8Array | null>;

export interface IconSheetInput {
  entries: readonly IconEntry[];
  /** The icon files' markup by their path in the system's files. */
  svgOf: (file: string) => string | undefined;
}

export interface IconSheets {
  files: Array<{ path: string; bytes: Uint8Array }>;
  warnings: DesignWarning[];
}

const HEX = /#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi;

function luminance(hex: string): number {
  const digits = hex.slice(1);
  const full = digits.length === 3 ? [...digits].map((d) => d + d).join("") : digits;
  const [r, g, b] = [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16) / 255) as [
    number,
    number,
    number
  ];
  return relativeLuminance([r, g, b]);
}

/** Every color of the icon is near-white: it vanishes on a white tile. */
function needsGreyTile(entry: IconEntry, svg: string): boolean {
  const colors = entry.colors ?? (entry.color ? [entry.color] : (svg.match(HEX) ?? []));
  return colors.length > 0 && colors.every((color) => luminance(color) >= LIGHT_LUMINANCE);
}

/** The icon as an image source: alone in its own document, so ids and `currentColor` never reach the sheet. */
function iconSource(entry: IconEntry, svg: string): string {
  const drawn = svg.replace(/currentColor/gi, entry.color ?? "#000000");
  const markup = /<svg\b[^>]*\bxmlns=/i.test(drawn)
    ? drawn
    : drawn.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return `data:image/svg+xml;base64,${Buffer.from(markup).toString("base64")}`;
}

function tileHtml(entry: IconEntry, svg: string): string {
  const grey = needsGreyTile(entry, svg);
  return (
    `<figure class="tile${grey ? " grey" : ""}"><img class="glyph" alt="" src="${iconSource(entry, svg)}">` +
    `<figcaption>${escapeHtml(entry.name)}</figcaption></figure>`
  );
}

const STYLE = `*{box-sizing:border-box}body{margin:0;background:#f1f1f3;font:13px/1.25 ui-monospace,Menlo,Consolas,monospace;color:#222}
.grid{display:grid;grid-template-columns:repeat(${SHEET_COLUMNS},${TILE.width - TILE.gap}px);gap:${TILE.gap}px;padding:${TILE.margin}px}
.tile{margin:0;height:${TILE.height - TILE.gap}px;background:#fff;border:1px solid #d4d4d8;border-radius:6px;display:flex;flex-direction:column;align-items:center;padding:10px 6px 6px}
.tile.grey{background:#8a8a90}.tile.grey figcaption{color:#fff}
.glyph{width:${TILE.glyph}px;height:${TILE.glyph}px;flex:none;object-fit:contain}
figcaption{margin-top:8px;text-align:center;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}`;

/** One sheet's page and the size it renders at. */
export function iconSheetPage(tiles: ReadonlyArray<{ entry: IconEntry; svg: string }>): {
  html: string;
  viewport: IconSheetViewport;
} {
  const rows = Math.ceil(tiles.length / SHEET_COLUMNS);
  return {
    html: `<!doctype html><meta charset="utf-8"><style>${STYLE}</style><div class="grid">${tiles
      .map((tile) => tileHtml(tile.entry, tile.svg))
      .join("")}</div>`,
    viewport: {
      width: SHEET_COLUMNS * TILE.width - TILE.gap + 2 * TILE.margin,
      height: rows * TILE.height - TILE.gap + 2 * TILE.margin
    }
  };
}

/** The default renderer: a PNG of the page in the render plane's browser. */
export const renderIconSheetPage: RenderIconSheet = async (html, viewport) => {
  const png = await rasterizeHtml(html, { ...viewport, type: "png" });
  return png ? new Uint8Array(png) : null;
};

let rendererForTest: RenderIconSheet | null = null;

/** Tests that import through the library (no deps to hand) replace the browser here; null restores it. */
export function setIconSheetRendererForTest(render: RenderIconSheet | null): void {
  rendererForTest = render;
}

/**
 * The icons as contact sheets, in `icons.json` order (the most used first).
 * The first sheet that cannot render ends the pass with one warning; the
 * sheets before it stay.
 */
export async function renderIconSheets(
  input: IconSheetInput,
  renderer?: RenderIconSheet
): Promise<IconSheets> {
  const render = renderer ?? rendererForTest ?? renderIconSheetPage;
  const out: IconSheets = { files: [], warnings: [] };
  const tiles = input.entries.flatMap((entry) => {
    const svg = input.svgOf(entry.file);
    return svg ? [{ entry, svg: svg.trim() }] : [];
  });
  const perSheet = SHEET_COLUMNS * SHEET_ROWS;
  for (let sheet = 0; sheet < Math.min(MAX_SHEETS, Math.ceil(tiles.length / perSheet)); sheet++) {
    const page = iconSheetPage(tiles.slice(sheet * perSheet, (sheet + 1) * perSheet));
    try {
      const png = await render(page.html, page.viewport);
      if (!png) {
        out.warnings.push(designWarning("icon_sheet_failed", { detail: "no browser available" }));
        break;
      }
      out.files.push({ path: iconSheetFile(sheet + 1), bytes: png });
    } catch (error) {
      noteSuppressedError("design-system-icon-sheet.icon-sheet.render", error, "best-effort");
      out.warnings.push(designWarning("icon_sheet_failed", { detail: unknownErrorMessage(error) }));
      break;
    }
  }
  return out;
}
