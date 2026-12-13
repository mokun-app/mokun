/**
 * The Word TOC field Mokun writes — one construction for create_document and
 * for edit_document's TOC refresh, so a refreshed TOC is byte-for-byte the
 * shape of a freshly created one: the docx library's TableOfContents with its
 * result (cached entries) filled in and the field never dirty (docx-toc-plan.ts).
 */

import { openZip } from "./document/zip-read.js";
import type { DocxTocEntry } from "./docx-toc-plan.js";

type DocxModule = typeof import("docx");

export function docxTocField(
  docx: DocxModule,
  alias: string,
  options: { depth: number; entries: readonly DocxTocEntry[]; hyperlink?: boolean }
): import("docx").TableOfContents {
  return new docx.TableOfContents(alias, {
    hyperlink: options.hyperlink ?? true,
    headingStyleRange: `1-${Math.max(1, Math.min(3, options.depth))}`,
    beginDirty: false,
    cachedEntries: options.entries
  });
}

/**
 * The field's paragraphs (the `w:sdtContent` children) exactly as create_document
 * writes them: entry paragraphs, the first carrying the field-begin run, the last
 * the field-end run. The caller swaps in the field code it has to keep.
 */
export async function renderDocxTocParagraphs(
  entries: readonly DocxTocEntry[],
  options: { hyperlink: boolean }
): Promise<string> {
  const docx = await import("docx");
  const field = docxTocField(docx, "Table of Contents", {
    depth: 3,
    entries,
    hyperlink: options.hyperlink
  });
  const buffer = await docx.Packer.toBuffer(
    new docx.Document({ sections: [{ children: [field] }] })
  );
  const zip = await openZip(new Uint8Array(buffer), (name) => name === "word/document.xml");
  const xml = new TextDecoder().decode(zip.bytes("word/document.xml") ?? new Uint8Array());
  const open = xml.indexOf("<w:sdtContent>");
  const close = xml.lastIndexOf("</w:sdtContent>");
  if (open < 0 || close < open) throw new Error("the docx TOC renderer wrote no field content");
  return xml.slice(open + "<w:sdtContent>".length, close);
}
