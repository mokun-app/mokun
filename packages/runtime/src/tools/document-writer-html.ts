/**
 * Document spec → self-contained print HTML. The second renderer of the ONE document spec: Chromium prints it
 * to PDF (`render-export.ts`), so "as PDF" never needs LibreOffice. Pictures
 * become data URIs, charts inline SVG, footnotes numbered endnotes; generated
 * lists (bibliography, figures, index, xrefs) come from the same expansion
 * the docx writer uses.
 */

import { readFile } from "node:fs/promises";

import { chartWithoutCaption, renderChartSvg } from "./chart/chart-svg.js";
import { escapeXml } from "./document/xml-lite.js";
import { fitImage, readImageInfo } from "./document/image-size.js";
import { expandDocxGeneratedBlocks } from "./document-writer-citations.js";
import { formatOfficeCell, isNumericCell, resolveTheme } from "./document-writer-theme.js";
import { tableMergePlan } from "./document-table-merge.js";
import type {
  DocumentBlock,
  DocumentTableSpec,
  DocumentTextRun,
  DocxSpec
} from "./document-writer-types.js";
import {
  tryResolveGrantedReadPath,
  type GrantPathContext
} from "./definitions/handlers/sandbox-roots.js";
import { officeSidecarCandidates } from "./definitions/write-target.js";
import { officeFileMatchesSidecar, readOfficeSidecar } from "./office-sidecar.js";
import { detectTextLanguage } from "../agent/chat-language-quality.js";
import { isRtlLanguage } from "../utils/language-tags.js";

const MAX_IMAGE_WIDTH = 640;

function safeHref(url: string): string | null {
  return /^(?:https?:|mailto:)/i.test(url.trim()) ? url.trim() : null;
}

interface RenderState {
  notes: string[];
  warnings: string[];
}

function note(state: RenderState, text: string): string {
  state.notes.push(text);
  const n = state.notes.length;
  return `<sup class="fn"><a href="#fn-${n}" id="fnref-${n}">${n}</a></sup>`;
}

function runHtml(run: DocumentTextRun, state: RenderState): string {
  let html = escapeXml(run.text);
  if (run.bold) html = `<strong>${html}</strong>`;
  if (run.italic) html = `<em>${html}</em>`;
  if (run.underline) html = `<u>${html}</u>`;
  if (run.strike) html = `<s>${html}</s>`;
  if (run.superscript) html = `<sup>${html}</sup>`;
  if (run.subscript) html = `<sub>${html}</sub>`;
  const style = [
    run.fontColor ? `color:#${run.fontColor.replace(/^#/, "")}` : "",
    run.fontSize ? `font-size:${run.fontSize}pt` : "",
    run.fontFamily ? `font-family:${escapeXml(run.fontFamily)}` : ""
  ].filter(Boolean);
  if (style.length) html = `<span style="${style.join(";")}">${html}</span>`;
  const href = run.link ? safeHref(run.link) : null;
  if (href) html = `<a href="${escapeXml(href)}">${html}</a>`;
  else if (run.anchor) html = `<a href="#${escapeXml(run.anchor)}">${html}</a>`;
  if (run.footnote) html += note(state, run.footnote);
  return html;
}

function paragraphHtml(block: DocumentBlock, state: RenderState): string {
  const body = block.runs?.length
    ? block.runs.map((run) => runHtml(run, state)).join("")
    : escapeXml(block.paragraph ?? "");
  const notes = [block.footnote, ...(block.footnotes ?? [])].filter((t): t is string =>
    Boolean(t?.trim())
  );
  const align = block.alignment ? ` style="text-align:${block.alignment}"` : "";
  const id = block.id ? ` id="${escapeXml(block.id)}"` : "";
  return `<p${id}${align}>${body}${notes.map((t) => note(state, t)).join("")}</p>`;
}

function tableHtml(table: DocumentTableSpec, spec: DocxSpec): string {
  const theme = resolveTheme(spec.theme, table.theme);
  const zebra = table.zebra ?? true;
  const merges = tableMergePlan(table);
  const spanAttrs = (row: number, col: number) => {
    const span = merges.span.get(`${row}:${col}`);
    return `${span && span.columnSpan > 1 ? ` colspan="${span.columnSpan}"` : ""}${span && span.rowSpan > 1 ? ` rowspan="${span.rowSpan}"` : ""}`;
  };
  const widths = table.widths?.length === table.columns.length ? table.widths : undefined;
  const total = widths?.reduce((a, b) => a + b, 0) ?? 0;
  const colgroup =
    widths && total > 0
      ? `<colgroup>${widths.map((w) => `<col style="width:${((w / total) * 100).toFixed(2)}%">`).join("")}</colgroup>`
      : "";
  const head = table.columns
    .map((c, col) =>
      merges.covered.has(`0:${col}`) ? "" : `<th${spanAttrs(0, col)}>${escapeXml(c)}</th>`
    )
    .join("");
  const rows = table.rows
    .map((row, r) => {
      const rowIndex = r + 1;
      const cells = table.columns
        .map((_, c) => {
          if (merges.covered.has(`${rowIndex}:${c}`)) return "";
          const cell = row[c];
          const rich = cell && typeof cell === "object" ? cell : undefined;
          const style = [
            rich?.bold ? "font-weight:600" : "",
            rich?.italic ? "font-style:italic" : "",
            rich?.fill ? `background:#${rich.fill.replace(/^#/, "")}` : "",
            rich?.fontColor ? `color:#${rich.fontColor.replace(/^#/, "")}` : "",
            rich?.align ? `text-align:${rich.align}` : ""
          ].filter(Boolean);
          const numeric = !rich?.align && isNumericCell(cell);
          return `<td${spanAttrs(rowIndex, c)}${numeric ? ' class="num"' : ""}${style.length ? ` style="${style.join(";")}"` : ""}>${escapeXml(formatOfficeCell(cell))}</td>`;
        })
        .join("");
      return `<tr${zebra && r % 2 === 1 ? ` style="background:#${theme.zebraFill}"` : ""}>${cells}</tr>`;
    })
    .join("");
  return `<table style="--th-bg:#${theme.headerFill};--th-fg:#${theme.headerColor};--bd:#${theme.borderColor}">${colgroup}<thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
}

async function imageHtml(
  block: DocumentBlock,
  ctx: GrantPathContext,
  state: RenderState
): Promise<string> {
  const image = block.image!;
  const abs = tryResolveGrantedReadPath(image.src, ctx, { mustExist: true });
  if (!abs) {
    state.warnings.push(`image not found or outside the granted folders: ${image.src}`);
    return "";
  }
  const bytes = await readFile(abs);
  const info = readImageInfo(bytes);
  if (!info) {
    state.warnings.push(`unsupported image format: ${image.src}`);
    return "";
  }
  const size = fitImage(
    info,
    {
      ...(image.width ? { width: image.width } : {}),
      ...(image.height ? { height: image.height } : {})
    },
    MAX_IMAGE_WIDTH
  );
  const mime = info.type === "jpg" ? "image/jpeg" : `image/${info.type}`;
  const id = image.id ?? block.id;
  const caption = image.caption ? `<figcaption>${escapeXml(image.caption)}</figcaption>` : "";
  return `<figure${id ? ` id="${escapeXml(id)}"` : ""}><img src="data:${mime};base64,${bytes.toString("base64")}" width="${size.width}" height="${size.height}" alt="${escapeXml(image.caption ?? "")}">${caption}</figure>`;
}

function tocHtml(blocks: DocumentBlock[], block: DocumentBlock): string {
  const depth = block.toc?.depth ?? 3;
  const items = blocks
    .filter((b) => b.heading && (b.level ?? 1) <= depth && b.id)
    .map(
      (b) =>
        `<li class="l${b.level ?? 1}"><a href="#${escapeXml(b.id!)}">${escapeXml(b.heading!)}</a></li>`
    )
    .join("");
  // No invented heading: the title is the model's, in the user's language.
  const title = block.toc?.title?.trim();
  return `<nav class="toc">${title ? `<h2>${escapeXml(title)}</h2>` : ""}<ol>${items}</ol></nav>`;
}

async function blockHtml(
  block: DocumentBlock,
  all: DocumentBlock[],
  spec: DocxSpec,
  ctx: GrantPathContext,
  state: RenderState
): Promise<string> {
  const parts: string[] = [];
  if (block.pageBreak) parts.push('<div class="page-break"></div>');
  if (block.toc) parts.push(tocHtml(all, block));
  if (block.heading) {
    const level = Math.min(3, Math.max(1, block.level ?? 1));
    parts.push(
      `<h${level}${block.id ? ` id="${escapeXml(block.id)}"` : ""}>${escapeXml(block.heading)}</h${level}>`
    );
  }
  if (
    block.paragraph !== undefined ||
    block.runs?.length ||
    ((block.footnote || block.footnotes?.length) && !block.heading)
  ) {
    parts.push(paragraphHtml(block, state));
  }
  if (block.bullets?.length) {
    const tag = block.numbered ? "ol" : "ul";
    parts.push(
      `<${tag}>${block.bullets.map((item) => `<li>${escapeXml(item)}</li>`).join("")}</${tag}>`
    );
  }
  if (block.quote) {
    const by = [block.quote.author, block.quote.source].filter(Boolean).join(", ");
    parts.push(
      `<blockquote>${escapeXml(block.quote.text)}${by ? `<footer>— ${escapeXml(by)}</footer>` : ""}</blockquote>`
    );
  }
  if (block.code) parts.push(`<pre><code>${escapeXml(block.code.text)}</code></pre>`);
  if (block.chart) {
    const caption = [block.chart.title, block.chart.source ?? ""].filter(Boolean).join(" — ");
    parts.push(
      `<figure class="chart">${renderChartSvg(chartWithoutCaption(block.chart))}${caption ? `<figcaption>${escapeXml(caption)}</figcaption>` : ""}</figure>`
    );
  }
  if (block.image) parts.push(await imageHtml(block, ctx, state));
  if (block.table?.columns.length) parts.push(tableHtml(block.table, spec));
  return parts.join("\n");
}

const PRINT_CSS = (font: string, size: number) => `
@page { size: A4; margin: 18mm 16mm; }
html { font-family: ${font}, "Helvetica Neue", Arial, sans-serif; font-size: ${size}pt; color: #111827; line-height: 1.45; }
body { margin: 0; }
h1 { font-size: 1.9em; margin: 0.2em 0 0.5em; } h2 { font-size: 1.4em; margin: 1.1em 0 0.4em; } h3 { font-size: 1.15em; margin: 1em 0 0.3em; }
h1, h2, h3 { break-after: avoid; color: #0F172A; }
p { margin: 0 0 0.6em; orphans: 3; widows: 3; }
table { border-collapse: collapse; width: 100%; margin: 0.6em 0 1em; font-size: 0.92em; break-inside: auto; }
th { background: var(--th-bg); color: var(--th-fg); text-align: start; }
th, td { border: 1px solid var(--bd); padding: 4px 7px; vertical-align: top; }
td.num { text-align: end; font-variant-numeric: tabular-nums; }
tr { break-inside: avoid; } thead { display: table-header-group; }
figure { margin: 0.8em 0; text-align: center; break-inside: avoid; }
figure svg, figure img { max-width: 100%; height: auto; }
figcaption { font-size: 0.85em; font-style: italic; color: #475569; margin-top: 0.3em; }
blockquote { margin: 0.8em 0; padding: 0.2em 1em; border-inline-start: 3px solid #CBD5E1; color: #334155; font-style: italic; }
blockquote footer { font-style: normal; font-size: 0.9em; margin-top: 0.3em; }
pre { background: #F1F5F9; padding: 8px 10px; border-radius: 4px; font-size: 0.85em; white-space: pre-wrap; }
.page-break { break-before: page; }
.toc ol { list-style: none; padding-inline-start: 0; } .toc .l2 { padding-inline-start: 1.2em; } .toc .l3 { padding-inline-start: 2.4em; }
.toc a { color: inherit; text-decoration: none; }
a { color: #1D4ED8; }
sup.fn a { text-decoration: none; }
.notes { margin-top: 2em; border-top: 1px solid #CBD5E1; font-size: 0.85em; }
`;

export interface DocumentHtmlResult {
  html: string;
  warnings: string[];
}

/** Render a document spec to one self-contained HTML page for printing. */
export async function buildDocumentHtml(
  spec: DocxSpec,
  ctx: GrantPathContext
): Promise<DocumentHtmlResult> {
  const expanded = expandDocxGeneratedBlocks(structuredClone(spec));
  const theme = resolveTheme(expanded.theme);
  const state: RenderState = { notes: [], warnings: [] };
  const body: string[] = [];
  for (const block of expanded.blocks)
    body.push(await blockHtml(block, expanded.blocks, expanded, ctx, state));
  if (state.notes.length) {
    body.push(
      `<section class="notes"><ol>${state.notes
        .map(
          (text, i) =>
            `<li id="fn-${i + 1}">${escapeXml(text)} <a href="#fnref-${i + 1}">↩</a></li>`
        )
        .join("")}</ol></section>`
    );
  }
  const title = escapeXml(expanded.properties?.title ?? expanded.title ?? "Document");
  // The document's own language and direction (Arabic / Hebrew print RTL, and
  // Han glyph variants follow the language), never a fixed `en`.
  const lang = detectTextLanguage(body.join(" ").replace(/<[^>]+>/g, " ")) ?? "und";
  const dir = isRtlLanguage(lang) ? "rtl" : "ltr";
  return {
    html: `<!doctype html><html lang="${lang}" dir="${dir}"><head><meta charset="utf-8"><title>${title}</title><style>${PRINT_CSS(theme.font, theme.fontSize)}</style></head><body>${body.join("\n")}</body></html>`,
    warnings: state.warnings
  };
}

/** Document spec → print HTML → PDF (null when no Chromium). */
export async function renderDocxSpecPdf(
  spec: DocxSpec,
  ctx: GrantPathContext,
  warnings: string[]
): Promise<Buffer | null> {
  const { renderHtmlToPdf } = await import("./browser-verify/render-export.js");
  const { html, warnings: htmlWarnings } = await buildDocumentHtml(spec, ctx);
  warnings.push(...htmlWarnings);
  const footerText = spec.footer?.text ?? "";
  return renderHtmlToPdf(html, {
    ...(spec.header?.text ? { headerText: spec.header.text } : {}),
    ...(footerText ? { footerText } : {}),
    pageNumbers: Boolean(spec.pageNumber || spec.footer?.pageNumber || spec.header?.pageNumber)
  });
}

/**
 * The HTML twin of a Mokun-created .docx as PDF — only while the file is
 * unchanged since its spec was written (an edited file renders from its bytes).
 */
export async function docxTwinPdf(abs: string, ctx: GrantPathContext): Promise<Buffer | null> {
  for (const candidate of officeSidecarCandidates(ctx.workspaceRoot, abs)) {
    const sidecar = await readOfficeSidecar<DocxSpec>(abs, candidate);
    if (!sidecar || sidecar.kind !== "docx") continue;
    if (!(await officeFileMatchesSidecar(abs, sidecar))) return null;
    return renderDocxSpecPdf(sidecar.spec, ctx, []);
  }
  return null;
}
