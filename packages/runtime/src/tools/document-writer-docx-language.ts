/**
 * Document-wide language defaults for generated Word files: the language of
 * the document's own text decides proofing language, East Asian run language
 * and right-to-left layout — the same fact the HTML writer reads for
 * `lang` / `dir`. Without it an Arabic or Hebrew report opened left-to-right
 * and every non-English document was spell-checked as English.
 */

import type { IDocumentDefaultsOptions } from "docx";

import { detectTextLanguage } from "../utils/chat-language-quality.js";
import { isRtlLanguage } from "../utils/language-tags.js";
import type { DocxSpec } from "./document-writer-types.js";

/** Keys whose strings are not prose (paths, ids, styles, formats). */
const NON_PROSE_KEYS = new Set([
  "path",
  "src",
  "image",
  "url",
  "href",
  "style",
  "type",
  "kind",
  "id",
  "ref",
  "from",
  "template",
  "font",
  "color",
  "format",
  "align",
  "alignment"
]);

function collectProse(value: unknown, out: string[], depth = 0): void {
  if (out.length > 400 || depth > 8) return;
  if (typeof value === "string") {
    if (/\p{L}/u.test(value)) out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) collectProse(entry, out, depth + 1);
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, entry] of Object.entries(value)) {
      if (!NON_PROSE_KEYS.has(key)) collectProse(entry, out, depth + 1);
    }
  }
}

const EAST_ASIAN = new Set(["ja", "zh", "ko"]);

export type DocxLanguageDefaults = IDocumentDefaultsOptions;

/** Document defaults for the spec's language, or undefined when its text has no clear language. */
export function docxLanguageDefaults(spec: DocxSpec): DocxLanguageDefaults | undefined {
  const prose: string[] = [];
  collectProse({ title: spec.title, blocks: spec.blocks }, prose);
  const lang = detectTextLanguage(prose.join("\n"));
  if (!lang) return undefined;
  if (isRtlLanguage(lang)) {
    // docx renders `bidirectional` in the paragraph defaults (w:bidi, pinned
    // by the test) but its style-options type does not declare it.
    const paragraph = { bidirectional: true } as NonNullable<DocxLanguageDefaults["paragraph"]>;
    return { paragraph, run: { language: { bidirectional: lang }, rightToLeft: true } };
  }
  if (EAST_ASIAN.has(lang)) return { run: { language: { eastAsia: lang } } };
  return { run: { language: { value: lang } } };
}
