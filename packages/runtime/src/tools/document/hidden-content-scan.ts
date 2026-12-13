/**
 * Hidden-content scan for attached documents (prompt-injection signal).
 *
 * Injected instructions are routinely planted where a human reviewer will not
 * see them but a text extractor will: Word runs marked `w:vanish` or set to a
 * 0.5–1 pt font, HTML hidden with CSS / the `hidden` attribute. The extracted
 * text still carries them to the model. This scan does not remove anything —
 * it counts, so the attachment manifest can say "this file hides text"; the
 * hard stop for what such text could make the agent do is the egress /
 * high-risk-action policy, not this detector.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";

import { readZipFileEntry } from "./zip-archive.js";

const MAX_SCANNED_XML_BYTES = 16 * 1024 * 1024; // @provenance cap
const MAX_SCANNED_HTML_BYTES = 8 * 1024 * 1024; // @provenance cap

/** Word run properties that make text invisible or unreadably small (sz is half-points). */
const DOCX_HIDDEN_RUN_RE =
  /<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*?(?:<w:vanish\s*\/>|<w:webHidden\s*\/>|<w:sz w:val="[12]"\s*\/>)(?:(?!<\/w:rPr>)[\s\S])*?<\/w:rPr>\s*<w:t[^>]*>[^<]*\S[^<]*<\/w:t>/g;

const HTML_HIDDEN_ELEMENT_RE =
  /<([a-z][a-z0-9]*)\b[^>]*(?:\shidden(?=[\s=>])|style\s*=\s*["'][^"']*(?:display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?:\.\d+)?(?:px|pt|em|rem)?\s*[;"'])[^"']*["'])[^>]*>\s*[^<\s][^<]*/gi;

export function countDocxHiddenRuns(documentXml: string): number {
  return documentXml.match(DOCX_HIDDEN_RUN_RE)?.length ?? 0;
}

export function countHtmlHiddenElements(html: string): number {
  return html.match(HTML_HIDDEN_ELEMENT_RE)?.length ?? 0;
}

/** Number of hidden text regions in the file (0 when none or unscannable). */
export async function scanHiddenDocumentContent(filePath: string): Promise<number> {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".docx") {
    const xml = await readZipFileEntry(filePath, "word/document.xml", MAX_SCANNED_XML_BYTES);
    return xml ? countDocxHiddenRuns(Buffer.from(xml).toString("utf8")) : 0;
  }
  if (ext === ".html" || ext === ".htm") {
    const bytes = await readFile(filePath);
    return countHtmlHiddenElements(bytes.subarray(0, MAX_SCANNED_HTML_BYTES).toString("utf8"));
  }
  return 0;
}
