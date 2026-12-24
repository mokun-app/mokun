/**
 * The one Office → paged PDF renderer chain. Every visual use — vision QA pages, client previews — goes
 * PDF → `page-render.ts`, so there is one place that knows how a Word, Excel
 * or PowerPoint file looks:
 *
 *   1. macOS Quick Look (`qlmanage -p` → the Office generator's HTML → Chromium
 *      print), which renders every slide / sheet / page of any file — OOXML
 *      decks one slide per run (`quicklook-deck.ts`),
 *   2. an installed LibreOffice (headless `soffice --convert-to pdf`),
 *   3. the HTML twin of a Mokun-created .docx (its spec sidecar, only while the
 *      file is unchanged since).
 *
 * The file's own bytes come first: the twin shows
 * the spec, so a renderer of the real file is the truer picture whenever one
 * exists; the twin covers Linux/Windows without LibreOffice.
 *
 * MS Office / Keynote exports are not used: they need an Automation prompt,
 * which a background render must never raise. Results are cached by content
 * hash. When nothing can render, the caller gets the engines tried and says so.
 */

import { createHash } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { execFileInProcessGroup } from "../../platform/process-group.js";
import { toolExecOptions } from "../../utils/bundled-tools.js";
import { failOpenBounds } from "../../utils/deadline.js";
import { opClass, type LearnedDeadlineSpec } from "../../utils/learned-deadline.js";
import { currentToolCallSignal } from "../../utils/tool-call-context.js";
import { docxWithTableWidths } from "../office-edit/docx-table-grid.js";
import { officePackSoffice } from "./office-pack.js";
import { joinSlidePreviews, openSlideSplitDeck } from "./quicklook-deck.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";

export type OfficeRenderEngine = "twin" | "quicklook" | "libreoffice";

/** Formats the chain can page (iWork stays with its own export path). */
export const OFFICE_RENDER_EXTENSIONS = new Set([
  "docx",
  "docm",
  "doc",
  "rtf",
  "odt",
  "pptx",
  "pptm",
  "ppt",
  "odp",
  "xlsx",
  "xlsm",
  "xls",
  "ods"
]);

/**
 * Host helpers run through `execFileInProcessGroup`: every exit path — success,
 * timeout, error, a cancelled tool call — leaves no process behind (a hung
 * `qlmanage` once outlived its caller by hours).
 */
function runHelper(
  file: string,
  args: readonly string[],
  timeout: number | LearnedDeadlineSpec,
  signal: AbortSignal | undefined,
  maxBuffer?: number
): Promise<{ stdout: string; stderr: string }> {
  return execFileInProcessGroup(file, args, {
    env: toolExecOptions().env,
    timeout,
    signal,
    maxBuffer
  });
}

const QUICKLOOK_BINARY = "/usr/bin/qlmanage";
/**
 * Priors of the learned render deadlines (`engineDeadline`): one `qlmanage` run, one LibreOffice conversion.
 * @provenance prior
 */
const QUICKLOOK_TIMEOUT_MS = 60_000;
// @provenance prior
const LIBREOFFICE_TIMEOUT_MS = 180_000;
/**
 * Cap on a whole deck render (one `qlmanage` run per slide, a few at a time): a runaway bound, each slide run learns its own deadline within it.
 * @provenance cap
 */
const QUICKLOOK_DECK_TIMEOUT_MS = 180_000;
const QUICKLOOK_DECK_CONCURRENCY = 4; // @provenance cap
/** Bumped when a renderer's output changes, so cached PDFs re-render. */
const RENDER_VERSION = 3; // @provenance contract

export type OfficeRenderResult =
  | { ok: true; pdfPath: string; engine: OfficeRenderEngine; cached: boolean }
  | { ok: false; tried: string[] };

export interface OfficeRenderOptions {
  cacheDir: string;
  /** Content hash of the file when the caller already has it. */
  sourceHash?: string;
  /** Builds the HTML-twin PDF for a Mokun-created file (null = no fresh twin). */
  twin?: () => Promise<Buffer | null>;
  /** Restrict the chain (tests, or a caller that needs one engine). */
  engines?: readonly OfficeRenderEngine[];
}

type FileKind = "document" | "presentation" | "spreadsheet";

function fileKind(ext: string): FileKind {
  if (["pptx", "pptm", "ppt", "odp"].includes(ext)) return "presentation";
  if (["xlsx", "xlsm", "xls", "ods"].includes(ext)) return "spreadsheet";
  return "document";
}

/** An installed LibreOffice: `MOKUN_LIBREOFFICE`, Mokun's Office rendering pack, `soffice` / `libreoffice` on PATH, the macOS app. */
export function findLibreOffice(): string | null {
  const override = process.env.MOKUN_LIBREOFFICE?.trim();
  if (override) return existsSync(override) ? override : null;
  const pack = officePackSoffice();
  if (pack) return pack;
  const pathDirs = (toolExecOptions().env.PATH ?? process.env.PATH ?? "")
    .split(path.delimiter)
    .filter(Boolean);
  const exe = process.platform === "win32" ? [".exe", ".com"] : [""];
  for (const dir of pathDirs) {
    for (const name of ["soffice", "libreoffice"]) {
      for (const suffix of exe) {
        const candidate = path.join(dir, `${name}${suffix}`);
        if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
      }
    }
  }
  const fixed =
    process.platform === "darwin"
      ? ["/Applications/LibreOffice.app/Contents/MacOS/soffice"]
      : process.platform === "win32"
        ? ["C:\\Program Files\\LibreOffice\\program\\soffice.exe"]
        : ["/usr/lib/libreoffice/program/soffice", "/opt/libreoffice/program/soffice"];
  return fixed.find((candidate) => existsSync(candidate)) ?? null;
}

let quickLookOverride: { binary: string; timeoutMs: number } | null = null;

/** Tests: a stand-in `qlmanage` and a short per-run timeout (null restores the real one). */
export function setQuickLookForTest(value: { binary: string; timeoutMs: number } | null): void {
  quickLookOverride = value;
}

function quickLookBinary(): string {
  return quickLookOverride?.binary ?? QUICKLOOK_BINARY;
}

/** Learned deadline of one renderer run; a render that times out falls through to the next engine. */
function engineDeadline(engine: string, priorMs: number, capMs = Infinity): LearnedDeadlineSpec {
  const bounds = failOpenBounds(priorMs);
  return {
    key: opClass("office-render", engine),
    priorMs: Math.min(priorMs, capMs),
    ceilingMs: Math.min(bounds.ceilingMs, capMs)
  };
}

/** `engine`: `quicklook` for a whole file, `quicklook-slide` for one slide of a deck (at most `remainingMs` left of its budget). */
function quickLookDeadline(
  engine: "quicklook" | "quicklook-slide",
  remainingMs = Infinity
): number | LearnedDeadlineSpec {
  return quickLookOverride
    ? Math.min(quickLookOverride.timeoutMs, remainingMs)
    : engineDeadline(engine, QUICKLOOK_TIMEOUT_MS, remainingMs);
}

function quickLookAvailable(): boolean {
  return process.platform === "darwin" && existsSync(quickLookBinary());
}

async function hashFile(filePath: string): Promise<string> {
  return createHash("sha256")
    .update(await readFile(filePath))
    .digest("hex");
}

const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  tif: "image/tiff",
  tiff: "image/tiff",
  svg: "image/svg+xml",
  css: "text/css",
  js: "text/javascript",
  pdf: "application/pdf"
};

/** Vector PDF attachment → PNG with `sips` (Quick Look is macOS-only, so `sips` is always there). */
async function rasterizeQuickLookPdf(
  pdfPath: string,
  signal: AbortSignal | undefined
): Promise<Buffer | null> {
  const out = `${pdfPath}.png`;
  try {
    await runHelper(
      "/usr/bin/sips",
      ["-s", "format", "png", "--resampleHeightWidthMax", "1600", pdfPath, "--out", out],
      15_000,
      signal
    );
    return await readFile(out);
  } catch (error) {
    console.warn(
      `[office-render] sips could not rasterize ${path.basename(pdfPath)}: ${unknownErrorMessage(error)}`
    );
    return null;
  }
}

/** Inline `AttachmentN.ext` references (src/href/url()) as data: URIs — the render page is offline. */
async function inlineAttachments(
  html: string,
  dir: string,
  signal: AbortSignal | undefined
): Promise<string> {
  const names = new Set<string>();
  for (const match of html.matchAll(
    /(?:src|href)="(Attachment\d+\.\w+)"|url\((['"]?)(Attachment\d+\.\w+)\2\)/g
  )) {
    names.add(match[1] ?? match[3]!);
  }
  let out = html;
  for (const name of names) {
    let ext = name.split(".").pop()!.toLowerCase();
    if (ext === "html") continue;
    let bytes: Buffer | null = await readFile(path.join(dir, name)).catch((error: unknown) => {
      noteSuppressedError("office-render.inlineAttachments", error, "probe");
      return null;
    });
    if (!bytes) continue;
    if (ext === "pdf") {
      // Quick Look draws every non-rect shape (rounded rects, ellipses, lines,
      // translucent fills) as a PDF attachment, which Chromium cannot show in an <img>.
      const png = await rasterizeQuickLookPdf(path.join(dir, name), signal);
      if (png) {
        bytes = png;
        ext = "png";
      }
    }
    const uri = `data:${MIME[ext] ?? "application/octet-stream"};base64,${bytes.toString("base64")}`;
    out = out.split(`"${name}"`).join(`"${uri}"`).split(`(${name})`).join(`(${uri})`);
  }
  return out;
}

/**
 * Office's own fonts (Aptos is the Office default since 2024) ship inside the
 * Office apps, not with macOS — Quick Look's HTML names them and Chromium
 * falls back to Times. Alias them to the closest system face for the preview.
 */
const OFFICE_FONT_ALIASES: Array<[string[], string, string]> = [
  [
    [
      "Aptos",
      "Aptos Display",
      "Aptos Narrow",
      "Segoe UI",
      "Segoe UI Semibold",
      "Calibri",
      "Calibri Light"
    ],
    "Helvetica Neue",
    "HelveticaNeue-Bold"
  ],
  [["Cambria", "Aptos Serif"], "Georgia", "Georgia-Bold"]
];
const OFFICE_FONT_FALLBACK_CSS = OFFICE_FONT_ALIASES.flatMap(([families, regular, bold]) =>
  families.flatMap((family) => [
    `@font-face{font-family:"${family}";src:local("${family}"),local("${regular}");font-weight:400}`,
    `@font-face{font-family:"${family}";src:local("${family} Bold"),local("${bold}");font-weight:700}`
  ])
).join("");

const PRINT_RESET = `${OFFICE_FONT_FALLBACK_CSS}html,body{margin:0!important;padding:0;background:#fff!important}`;

/** Quick Look's slide deck: one CSS page per slide at the slide's own size. */
function presentationPrintCss(html: string): string {
  const size = /div\.slide, div\.loading-slide \{ width: (\d+); height: (\d+);/.exec(html);
  const width = Number(size?.[1] ?? 720);
  const height = Number(size?.[2] ?? 405);
  return `<style>@page{size:${width}px ${height}px;margin:0}${PRINT_RESET}div.loading-slide{display:none!important}div.slide{margin:0!important;box-shadow:none!important;-webkit-box-shadow:none!important;break-after:page;page-break-after:always}</style>`;
}

/** Quick Look's Word view is one long page box: let the print engine paginate it on A4. */
function documentPrintCss(html: string): string {
  const viewport = Number(/content="width=(\d+)/.exec(html)?.[1] ?? 595);
  const zoom = (794 / viewport).toFixed(4); // A4 is 794 CSS px wide
  return `<style>@page{size:A4;margin:18mm 0}${PRINT_RESET}body{zoom:${zoom}}body>div:first-of-type{min-height:0!important;padding-top:0!important;padding-bottom:0!important}td>div{max-width:none!important}</style>`;
}

/** Quick Look's workbook is a tab frameset: every sheet becomes its own section, landscape A4, scaled to fit. */
async function spreadsheetHtml(
  preview: string,
  dir: string,
  signal: AbortSignal | undefined
): Promise<string> {
  const tabs = [
    ...preview.matchAll(/<div class="TabHeader">([^<]*)<\/div><a href="(Attachment\d+\.html)">/g)
  ];
  const sheets = tabs.length
    ? tabs.map((m) => ({ name: m[1]!, file: m[2]! }))
    : [{ name: "", file: "" }];
  const sections: string[] = [];
  for (const sheet of sheets) {
    const raw = sheet.file
      ? await readFile(path.join(dir, sheet.file), "utf8").catch((error: unknown) => {
          noteSuppressedError("office-render.spreadsheetHtml", error, "probe");
          return "";
        })
      : preview;
    const inlined = await inlineAttachments(raw, dir, signal);
    const head = /<head>([\s\S]*?)<\/head>/.exec(inlined)?.[1] ?? "";
    const body = /<body[^>]*>([\s\S]*?)<\/body>/.exec(inlined)?.[1] ?? inlined;
    const width = Math.max(
      0,
      ...[...body.matchAll(/<table style="width:(\d+)/g)].map((m) => Number(m[1]))
    );
    const zoom = width > 1060 ? (1060 / width).toFixed(4) : "1";
    const styles = [...head.matchAll(/<style[\s\S]*?<\/style>|<link[^>]*>/g)]
      .map((m) => m[0])
      .join("");
    sections.push(
      `<section style="break-after:page;page-break-after:always">${styles}` +
        (sheet.name
          ? `<h2 style="font:600 13px -apple-system,Helvetica,Arial,sans-serif;margin:0 0 8px">${sheet.name}</h2>`
          : "") +
        `<div style="zoom:${zoom}">${body}</div></section>`
    );
  }
  return `<html><head><meta charset="utf-8"><style>@page{size:A4 landscape;margin:12mm}${PRINT_RESET}section:last-child{break-after:auto!important;page-break-after:auto!important}</style></head><body>${sections.join("")}</body></html>`;
}

function withPrintCss(html: string, kind: FileKind): string {
  const css =
    kind === "presentation" || html.includes('class="slide"')
      ? presentationPrintCss(html)
      : documentPrintCss(html);
  // No doctype: Quick Look's markup uses unitless lengths (quirks mode).
  return html.includes("</head>") ? html.replace("</head>", `${css}</head>`) : `${css}${html}`;
}

/** One `qlmanage -p` run into `out`: the generated preview bundle, or null. */
async function quickLookBundle(
  filePath: string,
  out: string,
  timeout: number | LearnedDeadlineSpec,
  signal: AbortSignal | undefined
): Promise<{ dir: string; files: string[] } | null> {
  await runHelper(quickLookBinary(), ["-p", "-o", out, filePath], timeout, signal);
  const bundle = (await readdir(out)).find((name) => name.endsWith(".qlpreview"));
  if (!bundle) return null;
  const dir = path.join(out, bundle);
  return { dir, files: await readdir(dir) };
}

/**
 * A multi-slide OOXML deck, previewed one slide per `qlmanage` run (see
 * `quicklook-deck.ts` for why). Null when the file cannot be split, so the
 * caller previews the whole deck instead. The first failed slide stops its
 * siblings, and the call returns only once every run has exited.
 */
async function quickLookDeckHtml(
  filePath: string,
  out: string,
  outer: AbortSignal | undefined
): Promise<string | null> {
  const deck = await openSlideSplitDeck(filePath).catch((error: unknown) => {
    noteSuppressedError("office-render.quickLookDeckHtml", error, "probe");
    return null;
  });
  if (!deck || deck.slideCount < 2) return null;
  const deadline = Date.now() + QUICKLOOK_DECK_TIMEOUT_MS;
  const previews = new Array<string>(deck.slideCount);
  const stopSiblings = new AbortController();
  const signal = outer ? AbortSignal.any([outer, stopSiblings.signal]) : stopSiblings.signal;
  let next = 0;
  const failure: { failed: boolean; error?: unknown } = { failed: false };
  const worker = async (): Promise<void> => {
    while (!failure.failed && next < deck.slideCount) {
      const index = next++;
      try {
        const slideDir = path.join(out, `slide-${index + 1}`);
        await mkdir(slideDir);
        const copy = path.join(slideDir, `slide${path.extname(filePath)}`);
        await writeFile(copy, deck.slideCopy(index));
        const remaining = deadline - Date.now();
        if (remaining <= 0)
          throw new Error(`Quick Look deck render exceeded ${QUICKLOOK_DECK_TIMEOUT_MS} ms`);
        const bundle = await quickLookBundle(
          copy,
          slideDir,
          quickLookDeadline("quicklook-slide", remaining),
          signal
        );
        if (!bundle?.files.includes("Preview.html"))
          throw new Error(`Quick Look produced no HTML for slide ${index + 1}`);
        previews[index] = await inlineAttachments(
          await readFile(path.join(bundle.dir, "Preview.html"), "utf8"),
          bundle.dir,
          signal
        );
        await rm(copy, { force: true });
      } catch (error) {
        if (!failure.failed) {
          failure.failed = true;
          failure.error = error;
          stopSiblings.abort();
        }
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(QUICKLOOK_DECK_CONCURRENCY, deck.slideCount) }, worker)
  );
  if (failure.failed) throw failure.error;
  return joinSlidePreviews(previews);
}

/** The file Quick Look reads: a .docx with placeholder table grids goes as a copy with real widths. */
async function quickLookSource(filePath: string, out: string): Promise<string> {
  if (path.extname(filePath).toLowerCase() !== ".docx") return filePath;
  const bytes = await readFile(filePath);
  const filled = docxWithTableWidths(bytes);
  if (filled === bytes) return filePath;
  const copy = path.join(out, "source", path.basename(filePath));
  await mkdir(path.dirname(copy), { recursive: true });
  await writeFile(copy, filled);
  return copy;
}

async function renderWithQuickLook(
  filePath: string,
  kind: FileKind,
  signal: AbortSignal | undefined
): Promise<Buffer | null> {
  const out = await mkdtemp(path.join(tmpdir(), "mokun-ql-render-"));
  try {
    let html = kind === "presentation" ? await quickLookDeckHtml(filePath, out, signal) : null;
    if (html !== null) {
      html = withPrintCss(html, kind);
    } else {
      const source = await quickLookSource(filePath, out);
      const bundle = await quickLookBundle(source, out, quickLookDeadline("quicklook"), signal);
      if (!bundle) return null;
      const { dir, files } = bundle;
      // Some generators hand back a finished PDF.
      if (files.includes("Preview.pdf")) return await readFile(path.join(dir, "Preview.pdf"));
      if (!files.includes("Preview.html")) return null;
      const preview = await readFile(path.join(dir, "Preview.html"), "utf8");
      html =
        kind === "spreadsheet" || preview.includes('class="TabHeader"')
          ? await spreadsheetHtml(preview, dir, signal)
          : withPrintCss(await inlineAttachments(preview, dir, signal), kind);
    }
    const { renderHtmlToPdf } = await import("../browser-verify/render-export.js");
    return await renderHtmlToPdf(html, { cssPageSize: true });
  } catch (error) {
    console.warn(
      `[office-render] Quick Look failed for ${path.basename(filePath)}: ${unknownErrorMessage(error)}`
    );
    return null;
  } finally {
    await rm(out, { recursive: true, force: true }).catch((error: unknown) => {
      noteSuppressedError("office-render.renderWithQuickLook", error, "best-effort");
      return undefined;
    });
  }
}

async function renderWithLibreOffice(
  binary: string,
  filePath: string,
  signal: AbortSignal | undefined
): Promise<Buffer | null> {
  const out = await mkdtemp(path.join(tmpdir(), "mokun-lo-render-"));
  try {
    // A private profile: a running LibreOffice instance must not swallow the conversion.
    const profile = `file://${path.join(out, "profile").split(path.sep).join("/")}`;
    await runHelper(
      binary,
      [
        `-env:UserInstallation=${profile}`,
        "--headless",
        "--convert-to",
        "pdf",
        "--outdir",
        out,
        filePath
      ],
      engineDeadline("libreoffice", LIBREOFFICE_TIMEOUT_MS),
      signal,
      16 * 1024 * 1024
    );
    const pdf = path.join(out, `${path.basename(filePath, path.extname(filePath))}.pdf`);
    return existsSync(pdf) ? await readFile(pdf) : null;
  } catch (error) {
    console.warn(
      `[office-render] LibreOffice failed for ${path.basename(filePath)}: ${unknownErrorMessage(error)}`
    );
    return null;
  } finally {
    await rm(out, { recursive: true, force: true }).catch((error: unknown) => {
      noteSuppressedError("office-render.renderWithLibreOffice", error, "best-effort");
      return undefined;
    });
  }
}

/** Render an Office file to a paged PDF through the chain; cached by content hash. */
export async function renderOfficeToPdf(
  filePath: string,
  options: OfficeRenderOptions
): Promise<OfficeRenderResult> {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  if (!OFFICE_RENDER_EXTENSIONS.has(ext))
    return { ok: false, tried: [`.${ext} is not an Office format`] };
  const hash = options.sourceHash ?? (await hashFile(filePath));
  await mkdir(options.cacheDir, { recursive: true });
  const cacheBase = path.join(options.cacheDir, `${hash.slice(0, 24)}-v${RENDER_VERSION}`);
  const allowed = (engine: OfficeRenderEngine) =>
    !options.engines || options.engines.includes(engine);
  for (const engine of ["quicklook", "libreoffice", "twin"] as const) {
    if (!allowed(engine)) continue;
    const cached = `${cacheBase}-${engine}.pdf`;
    if (existsSync(cached)) return { ok: true, pdfPath: cached, engine, cached: true };
  }
  // A cancelled tool call stops the running helper and the rest of the chain.
  const signal = currentToolCallSignal();
  const tried: string[] = [];
  const attempts: Array<[OfficeRenderEngine, () => Promise<Buffer | null>]> = [];
  const quickLook = allowed("quicklook") && quickLookAvailable();
  if (quickLook)
    attempts.push(["quicklook", () => renderWithQuickLook(filePath, fileKind(ext), signal)]);
  const libreOffice = allowed("libreoffice") ? findLibreOffice() : null;
  if (libreOffice)
    attempts.push(["libreoffice", () => renderWithLibreOffice(libreOffice, filePath, signal)]);
  if (options.twin && allowed("twin")) attempts.push(["twin", options.twin]);
  for (const [engine, render] of attempts) {
    if (signal?.aborted) break;
    const pdf = await render().catch((error: unknown) => {
      noteSuppressedError("office-render.renderOfficeToPdf", error, "probe");
      return null;
    });
    if (pdf && pdf.subarray(0, 5).toString("latin1") === "%PDF-") {
      const target = `${cacheBase}-${engine}.pdf`;
      await writeFile(target, pdf);
      return { ok: true, pdfPath: target, engine, cached: false };
    }
    tried.push(
      engine === "twin"
        ? "Mokun's own layout (no fresh spec)"
        : engine === "quicklook"
          ? "Quick Look"
          : "LibreOffice"
    );
  }
  if (allowed("quicklook") && !quickLook) tried.push("Quick Look (macOS only)");
  if (allowed("libreoffice") && !libreOffice) tried.push("LibreOffice (not installed)");
  return { ok: false, tried };
}
