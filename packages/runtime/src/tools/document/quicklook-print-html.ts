/**
 * Quick Look's HTML preview made printable: attachments inlined, Office fonts
 * aliased and one print stylesheet per file kind.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";

import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";
import { runHelper } from "./office-render-process.js";

export type FileKind = "document" | "presentation" | "spreadsheet";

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
export async function inlineAttachments(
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
      noteSuppressedError("quicklook-print-html.inlineAttachments", error, "probe");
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
export async function spreadsheetHtml(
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
          noteSuppressedError("quicklook-print-html.spreadsheetHtml", error, "probe");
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

export function withPrintCss(html: string, kind: FileKind): string {
  const css =
    kind === "presentation" || html.includes('class="slide"')
      ? presentationPrintCss(html)
      : documentPrintCss(html);
  // No doctype: Quick Look's markup uses unitless lengths (quirks mode).
  return html.includes("</head>") ? html.replace("</head>", `${css}</head>`) : `${css}${html}`;
}
