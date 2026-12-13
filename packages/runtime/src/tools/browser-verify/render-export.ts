/**
 * Headless render services on the browser-verify Chromium: SVG → PNG for charts in docx/xlsx, HTML → PDF for document
 * and dashboard export. One browser owner (warm-session), no LibreOffice.
 *
 * Pages are offline (`render-page.ts`), except a model-written page, which
 * renders under the viewer's network policy (`render-network.ts`). Returns null
 * when Chromium is unavailable — callers degrade (data table / no PDF) and say so.
 */

import { escapeXml } from "../document/xml-lite.js";
import { withArtifactPage, type ArtifactMount } from "./artifact-page.js";
import {
  DECK_CAPTURE_CHROME_CSS,
  FINISH_ANIMATIONS_SCRIPT,
  renderDeadline,
  settleFonts,
  withRenderPage,
  type AssetServer,
  type RenderPage
} from "./render-page.js";

export type { RenderPage };
export { RENDER_ASSET_TYPES, withArtifactPage, type ArtifactPageOptions } from "./artifact-page.js";
export { inspectRenderedPage, type RenderedPageInspection } from "./render-inspect.js";

/**
 * Print fidelity: a container with a fixed height that clips its overflow
 * (a deck stage of 100vh with overflow hidden) would print its first
 * screen only. Under print media every such clipping container grows to its
 * content, so every slide / row reaches the PDF.
 */
const EXPAND_CLIPPED_FOR_PRINT_SCRIPT = `(() => {
  let expanded = 0;
  for (const el of document.querySelectorAll("body, body *")) {
    const style = getComputedStyle(el);
    const clips = ["hidden", "clip", "auto", "scroll"].includes(style.overflowY);
    if (!clips || el.scrollHeight <= el.clientHeight + 1) continue;
    el.style.setProperty("height", "auto", "important");
    el.style.setProperty("max-height", "none", "important");
    el.style.setProperty("overflow", "visible", "important");
    expanded += 1;
  }
  return expanded;
})()`;

/** Rasterize a standalone SVG (width × height px) at `scale` → PNG bytes. */
export async function rasterizeSvg(
  svg: string,
  width: number,
  height: number,
  scale = 2
): Promise<Buffer | null> {
  return withRenderPage(
    { deviceScaleFactor: scale, width, height, learn: renderDeadline("svg") },
    async (page) => {
      await page.setContent(
        `<!doctype html><html><head><style>html,body{margin:0;padding:0;background:#fff}svg{display:block}</style></head><body>${svg}</body></html>`,
        { waitUntil: "load" }
      );
      return page.screenshot({ type: "png", clip: { x: 0, y: 0, width, height } });
    }
  );
}

export interface PdfRenderOptions {
  format?: "A4" | "Letter";
  landscape?: boolean;
  /** Run page scripts (dashboards); documents render without JS. */
  javaScript?: boolean;
  /** Running header / footer text and "page / total" numbering. */
  headerText?: string;
  footerText?: string;
  pageNumbers?: boolean;
  /** Page size and margins come from the page's own `@page` rule (paged previews). */
  cssPageSize?: boolean;
  /** Grow clipping fixed-height containers under print media (artifact export). */
  expandClipped?: boolean;
}

/** Print a self-contained HTML page to PDF (print CSS applies). */
export async function renderHtmlToPdf(
  html: string,
  options: PdfRenderOptions = {}
): Promise<Buffer | null> {
  const scripted = options.javaScript ?? false;
  return withRenderPage(
    {
      javaScript: scripted,
      learn: renderDeadline("pdf"),
      ...(scripted ? { network: true } : {})
    },
    async (page) => {
      await page.setContent(html, { waitUntil: "load" });
      if (scripted) {
        await settleFonts(page);
        await page.waitForTimeout(300);
        await page.evaluate(FINISH_ANIMATIONS_SCRIPT);
      }
      if (options.expandClipped) {
        await page.emulateMedia({ media: "print" });
        await page.evaluate(EXPAND_CLIPPED_FOR_PRINT_SCRIPT);
      }
      const chrome = Boolean(options.headerText || options.footerText || options.pageNumbers);
      const style =
        'style="width:100%;font-family:-apple-system,Helvetica,Arial,sans-serif;font-size:8px;color:#64748B;padding:0 16mm;display:flex;justify-content:space-between"';
      return page.pdf({
        format: options.format ?? "A4",
        landscape: options.landscape ?? false,
        printBackground: true,
        ...(options.cssPageSize
          ? { preferCSSPageSize: true }
          : { margin: { top: "18mm", bottom: "18mm", left: "16mm", right: "16mm" } }),
        ...(chrome
          ? {
              displayHeaderFooter: true,
              headerTemplate: `<div ${style}><span>${escapeXml(options.headerText ?? "")}</span></div>`,
              footerTemplate: `<div ${style}><span>${escapeXml(options.footerText ?? "")}</span>${
                options.pageNumbers
                  ? '<span><span class="pageNumber"></span> / <span class="totalPages"></span></span>'
                  : ""
              }</div>`
            }
          : {})
      });
    }
  );
}

/** Runs in the render page: load pdf.js from blob URLs, draw each wanted page on a canvas, return PNG base64. */
const PDFJS_RENDER_SCRIPT = `async function render(a) {
  const blobUrl = (source) => URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
  const pdfjs = await import(blobUrl(a.lib));
  pdfjs.GlobalWorkerOptions.workerSrc = blobUrl(a.worker);
  const bytes = Uint8Array.from(atob(a.data), (c) => c.charCodeAt(0));
  const doc = await pdfjs.getDocument({
    data: bytes,
    isEvalSupported: false,
    standardFontDataUrl: a.assetHost + "standard_fonts/",
    cMapUrl: a.assetHost + "cmaps/",
    cMapPacked: true
  }).promise;
  const out = [];
  for (const number of a.wanted) {
    if (number < 1 || number > doc.numPages) continue;
    const page = await doc.getPage(number);
    const base = page.getViewport({ scale: 1 });
    const scale = a.longEdge ? a.longEdge / Math.max(base.width, base.height) : a.dpi / 72;
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: context, viewport }).promise;
    out.push({ page: number, png: canvas.toDataURL("image/png").split(",")[1] });
  }
  return out;
}`;

/** Reserved host the render page loads pdf.js fonts and CMaps from (served from the shipped pdfjs-dist). */
const PDFJS_ASSET_HOST = "https://pdfjs.mokun.invalid/";

async function pdfjsAssets(): Promise<{ lib: string; worker: string; serve: AssetServer }> {
  const { createRequire } = await import("node:module");
  const { readFileSync, existsSync } = await import("node:fs");
  const path = await import("node:path");
  const require = createRequire(import.meta.url);
  const root = path.dirname(require.resolve("pdfjs-dist/package.json"));
  const serve: AssetServer = (url) => {
    if (!url.startsWith(PDFJS_ASSET_HOST)) return null;
    const rel = decodeURIComponent(url.slice(PDFJS_ASSET_HOST.length)).replace(/\?.*$/, "");
    if (!/^(?:standard_fonts|cmaps)\/[\w.-]+$/.test(rel)) return null;
    const file = path.join(root, rel);
    return existsSync(file)
      ? { body: readFileSync(file), contentType: "application/octet-stream" }
      : null;
  };
  return {
    lib: readFileSync(path.join(root, "build", "pdf.min.mjs"), "utf8"),
    worker: readFileSync(path.join(root, "build", "pdf.worker.min.mjs"), "utf8"),
    serve
  };
}

/**
 * Rasterize PDF pages with pdf.js inside the bundled Chromium — the portable
 * renderer (decision 7: no pdfium/canvas download, no Ghostscript). Pages are
 * 1-based; each comes back as PNG bytes, the long edge at `longEdge` px when
 * given, else at `dpi`. Null when Chromium is unavailable.
 */
export async function rasterizePdfInBrowser(
  pdf: Buffer,
  pages: readonly number[],
  options: { dpi?: number; longEdge?: number } = {}
): Promise<Array<{ page: number; png: Buffer }> | null> {
  const assets = await pdfjsAssets();
  return withRenderPage(
    { javaScript: true, assets: assets.serve, learn: renderDeadline("pdfjs-raster") },
    async (page) => {
      await page.setContent("<!doctype html><html><body></body></html>", { waitUntil: "load" });
      const args = {
        lib: assets.lib,
        worker: assets.worker,
        data: pdf.toString("base64"),
        wanted: [...pages],
        dpi: options.dpi ?? 150,
        longEdge: options.longEdge ?? 0,
        assetHost: PDFJS_ASSET_HOST
      };
      // A plain-JS page script: transpilers that keep function names inject helpers the page lacks.
      const rendered = await page.evaluate<Array<{ page: number; png: string }>>(
        `(${PDFJS_RENDER_SCRIPT})(${JSON.stringify(args)})`
      );
      return rendered.map((entry) => ({ page: entry.page, png: Buffer.from(entry.png, "base64") }));
    }
  );
}

export interface HtmlRasterOptions {
  width?: number;
  height?: number;
  /** Device scale factor (2 = retina). */
  scale?: number;
  /** Capture the whole scroll height instead of the viewport. */
  fullPage?: boolean;
  type?: "png" | "jpeg";
  /** JPEG quality 0–100. */
  quality?: number;
  /** The page's folder: relative CSS/JS/images load from here (and nowhere else). */
  baseDir?: string;
  /** Folders served under a prefix of the page's own (see `ArtifactPageOptions.mounts`). */
  mounts?: readonly ArtifactMount[];
  /** Draw the page's composed frame: it opens under `prefers-reduced-motion: reduce`. */
  reducedMotion?: boolean;
  /** Scroll position (CSS px) to capture from, e.g. where a viewer left the page. */
  scroll?: { x: number; y: number };
}

/**
 * Screenshot an HTML page with its scripts on — previews, project covers and
 * PNG export — as the viewer would show it (`withArtifactPage`). Null when
 * Chromium is unavailable.
 */
export async function rasterizeHtml(
  html: string,
  options: HtmlRasterOptions = {}
): Promise<Buffer | null> {
  return withArtifactPage(
    html,
    {
      width: options.width ?? 1280,
      height: options.height ?? 800,
      scale: options.scale ?? 1,
      learn: renderDeadline("screenshot"),
      ...(options.baseDir ? { baseDir: options.baseDir } : {}),
      ...(options.mounts ? { mounts: options.mounts } : {})
    },
    async (page, load) => {
      if (options.reducedMotion) await page.emulateMedia({ reducedMotion: "reduce" });
      await load();
      await page.waitForTimeout(300);
      await page.evaluate(FINISH_ANIMATIONS_SCRIPT);
      if (options.scroll) {
        await page.evaluate(
          `window.scrollTo({ left: ${Number(options.scroll.x) || 0}, top: ${Number(options.scroll.y) || 0}, behavior: "instant" }); new Promise((done) => requestAnimationFrame(() => done(true)))`
        );
      }
      const type = options.type ?? "png";
      return page.screenshot({
        type,
        fullPage: options.fullPage ?? false,
        ...(type === "jpeg" ? { quality: options.quality ?? 80 } : {})
      });
    }
  );
}

export interface DeckRasterOptions {
  width: number;
  height: number;
  scale: number;
  quality: number;
  baseDir?: string;
  /** Zero-based slides to shoot, in order. */
  indices: readonly number[];
}

/**
 * One JPEG per requested slide of a deck page from a single page load: each slide is shown through the
 * stage's own `mokunDeck.go` (a stage without the script shows every slide stacked, so the slide's
 * element is shot instead). Null when Chromium is unavailable.
 */
export async function rasterizeDeckSlides(
  html: string,
  options: DeckRasterOptions
): Promise<Map<number, Buffer> | null> {
  return withArtifactPage(
    html,
    {
      width: options.width,
      height: options.height,
      scale: options.scale,
      learn: renderDeadline("deck-thumbnails"),
      ...(options.baseDir ? { baseDir: options.baseDir } : {})
    },
    async (page, load) => {
      await load();
      await page.addStyleTag({ content: DECK_CAPTURE_CHROME_CSS });
      await page.waitForTimeout(300);
      const live = Boolean(await page.evaluate("typeof window.mokunDeck?.go === 'function'"));
      const jpeg = { type: "jpeg", quality: options.quality } as const;
      const shots = new Map<number, Buffer>();
      for (const index of options.indices) {
        if (live) {
          await page.evaluate(`window.mokunDeck.go(${index + 1})`);
          await page.waitForTimeout(120);
          await page.evaluate(FINISH_ANIMATIONS_SCRIPT);
          shots.set(index, await page.screenshot(jpeg));
        } else {
          await page.evaluate(FINISH_ANIMATIONS_SCRIPT);
          const slide = page.locator("[data-deck] > [data-slide]").nth(index);
          shots.set(index, await slide.screenshot(jpeg));
        }
      }
      return shots;
    }
  );
}
