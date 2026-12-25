/**
 * Helpers for converting a fetched web_fetch response body into Markdown:
 * JS-shell detection (so the model reaches for a real browser instead of
 * trusting an empty static HTML page) and PDF text extraction.
 */

import { writeFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { decodeEntities } from "../../utils/html-to-markdown.js";
import { latinEquivalentCutIndex, latinEquivalentLength } from "../../utils/text-segmentation.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";

import { truncate } from "../../utils/text-utils.js";
import { readCapped } from "../../utils/guarded-fetch.js";
/**
 * Safety cap on the page text a structured scrape extracts records from; the model sees records, not this text.
 * @provenance cap
 */
export const FETCH_MAX_CHARS = 10_000;
/**
 * Safety cap on the characters one page read keeps in memory — not what the
 * model sees. The reading step (`web-passage-select.ts`) picks the passages
 * that match the goal from the whole page instead of the first screenful, so a
 * long report or paper is read where its answer is, not only at its head; the
 * model-facing excerpt and digest input are sized from the live window
 * (`web-fetch-digest.ts`).
 * @provenance cap
 */
export const FETCH_READ_MAX_CHARS = 48_000;
/**
 * Safety cap on raw HTML fed to the markdown converter (input-side guard).
 * @provenance cap
 */
export const HTML_CONVERT_MAX_CHARS = 600_000;
/**
 * Largest PDF web_fetch will buffer for text extraction.
 * @provenance cap
 */
export const PDF_MAX_BYTES = 50 * 1024 * 1024;

/**
 * Most of a text, HTML or JSON body web_fetch downloads; far above what
 * survives `FETCH_READ_MAX_CHARS`, so only a data dump or log is cut.
 * @provenance cap
 */
export const TEXT_BODY_MAX_BYTES = 8 * 1024 * 1024;

/** The first `maxBytes` of a body; the rest of the stream is cancelled, never buffered. */
export async function readBodyPrefix(response: Response, maxBytes: number): Promise<Buffer> {
  const reader = response.body?.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (reader && total < maxBytes) {
    const { done, value } = (await reader.read()) as
      { done: true; value?: undefined } | { done: false; value: Uint8Array };
    if (done) break;
    chunks.push(value.subarray(0, maxBytes - total));
    total += value.byteLength;
  }
  await reader?.cancel();
  return Buffer.concat(chunks);
}

/**
 * SPA shells ship large HTML payloads (bundle references, hydration state)
 * that convert to almost no readable text. When the ratio collapses, the
 * model should reach for a real browser instead of trusting the fetch.
 */
export function looksLikeJsShell(html: string, markdown: string): boolean {
  return html.length > 20_000 && latinEquivalentLength(markdown) < 400;
}

/**
 * Static sites whose nav/footer was stripped can convert to almost nothing
 * without being a 20k SPA shell. Those pages still have href/src the model
 * needs — attach a bounded HTML skeleton instead of asking it to guess.
 */
export function looksLikeThinMarkdown(html: string, markdown: string): boolean {
  return html.length > 500 && latinEquivalentLength(markdown.trim()) < 700;
}

const SKELETON_MAX_LINKS = 40; // @provenance cap
const SKELETON_MAX_IMAGES = 20; // @provenance cap
const SKELETON_MAX_LINK_TEXT = 80;
const SKELETON_MAX_CHARS = 3_500;

function stripTags(html: string): string {
  return decodeEntities(
    html
      .replace(/<[^<>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

/** Bounded href/src/alt/text extract from source HTML when markdown is too thin. */
export function formatHtmlSkeleton(html: string): string {
  const links: string[] = [];
  const seenHref = new Set<string>();
  // Tags end at the next `<` and link text at the next `<a`: an unclosed one never scans the rest of the page.
  const aRe = /<a\s[^<>]*href\s*=\s*["']([^"']+)["'][^<>]*>([^<]*(?:<(?!\/?a[\s>])[^<]*)*)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = aRe.exec(html)) !== null && links.length < SKELETON_MAX_LINKS) {
    const href = match[1]!.trim();
    if (!href || href.startsWith("javascript:") || href === "#") continue;
    if (seenHref.has(href)) continue;
    seenHref.add(href);
    const linkText = stripTags(match[2] ?? "");
    const text = linkText.slice(0, latinEquivalentCutIndex(linkText, SKELETON_MAX_LINK_TEXT));
    links.push(text ? `- ${text} → ${href}` : `- ${href}`);
  }

  const images: string[] = [];
  const imgRe = /<img\b[^<>]*>/gi;
  while ((match = imgRe.exec(html)) !== null && images.length < SKELETON_MAX_IMAGES) {
    const tag = match[0] ?? "";
    const src = tag.match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1]?.trim();
    if (!src) continue;
    const alt = tag.match(/\balt\s*=\s*["']([^"']*)["']/i)?.[1]?.trim() ?? "";
    images.push(alt ? `- ${alt} → ${src}` : `- ${src}`);
  }

  const lines = [
    "[html skeleton — markdown conversion was thin; links and images from source HTML]"
  ];
  if (links.length > 0) {
    lines.push("Links:", ...links);
  }
  if (images.length > 0) {
    lines.push("Images:", ...images);
  }
  if (links.length === 0 && images.length === 0) {
    lines.push(
      "(no <a href> or <img src> found — page may be JS-rendered; try web_fetch render_javascript:true or a browser MCP)"
    );
  }
  const skeleton = lines.join("\n");
  return skeleton.slice(0, latinEquivalentCutIndex(skeleton, SKELETON_MAX_CHARS));
}

/**
 * Extract text from a PDF response body via the document extractor
 * (pdfjs-dist), which needs a file on disk.
 */
export async function extractPdfResponse(
  response: Response,
  url: string
): Promise<{ success: boolean; content?: string; error?: string }> {
  const tmpPath = path.join(
    tmpdir(),
    `mokun-fetch-${Date.now()}-${Math.random().toString(36).slice(2)}.pdf`
  );
  try {
    const declaredBytes = Number(response.headers.get("content-length") ?? "");
    if (Number.isFinite(declaredBytes) && declaredBytes > PDF_MAX_BYTES) {
      await response.body?.cancel().catch((error: unknown) => {
        noteSuppressedError("web-search-page-fetch.extractPdfResponse", error, "probe");
      });
      return {
        success: false,
        error: `PDF at ${url} is ${Math.round(declaredBytes / 1024 / 1024)} MB — too large to extract (limit ${PDF_MAX_BYTES / 1024 / 1024} MB).`
      };
    }
    const buffer = await readCapped(response, PDF_MAX_BYTES);
    if (!buffer) {
      return {
        success: false,
        error: `PDF at ${url} is too large to extract (limit ${PDF_MAX_BYTES / 1024 / 1024} MB).`
      };
    }
    writeFileSync(tmpPath, buffer);
    const { extractDocumentText } = await import("../document-extractor.js");
    const doc = await extractDocumentText(tmpPath);
    const content = truncate(doc.text.trim(), FETCH_READ_MAX_CHARS, "");
    if (content.length === 0) {
      return { success: false, error: `PDF at ${url} contained no extractable text.` };
    }
    // Scanned/image-only PDFs yield a sliver of text (or just metadata) from
    // pdfjs-dist. The wording is an escalation marker: the web_fetch engine
    // slot re-fetches URLs whose PDF failed this way through donsetch
    // (pixel-fusion + OCR) — see shouldEscalate in web-fetch-engine.ts.
    if (latinEquivalentLength(content) < 400 && buffer.byteLength > 200_000) {
      return {
        success: false,
        error: `PDF at ${url} yielded only ${content.length} chars of text for a ${Math.round(buffer.byteLength / 1024)} KB file — likely image-only (scanned) pages.`
      };
    }
    return { success: true, content };
  } catch (error) {
    const msg = unknownErrorMessage(error, "unknown error");
    return { success: false, error: `PDF extraction failed for ${url}: ${msg}` };
  } finally {
    try {
      unlinkSync(tmpPath);
    } catch (error) {
      noteSuppressedError("web-search-page-fetch.extractPdfResponse", error);
    }
  }
}
