/**
 * Taking pages out of a document for good. A PDF writer saves every object it
 * holds, so unlinking a page from the page tree leaves its content in the file:
 * the page, its annotations and its form fields are deleted here, and the save
 * keeps only what the trailer still reaches. A reference left behind (a link or
 * bookmark to a removed page) then points at nothing, which readers treat as null.
 */

import type { PDFDict, PDFName, PDFObject, PDFRef } from "@cantoo/pdf-lib";

import { escapeRegExp } from "../../utils/literal-string.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { PdfDoc, PdfLib } from "./pdf-lib-common.js";
import { xmpVerdict, type XmpVerdict } from "./pdf-xmp.js";

/** Structure-tree entries that repeat what a page says. */
const STRUCT_TEXT_KEYS = ["ActualText", "Alt", "E", "T"];

/** Remove the pages at the 0-based `indices`, with everything that only belongs to them. */
export function removePages(lib: PdfLib, doc: PdfDoc, indices: readonly number[]): void {
  const pages = indices.map((index) => doc.getPage(index));
  for (const index of [...indices].sort((a, b) => b - a)) doc.removePage(index);
  const keptAnnots = new Set(doc.getPages().flatMap((page) => page.node.Annots()?.asArray() ?? []));
  const removed = new Set<PDFObject>();
  for (const page of pages) {
    removed.add(page.ref);
    for (const annot of page.node.Annots()?.asArray() ?? []) {
      if (annot instanceof lib.PDFRef && !keptAnnots.has(annot)) doc.context.delete(annot);
    }
  }
  pruneFormFields(lib, doc);
  stripStructureText(lib, doc, removed);
}

/** Whether copying these pages would follow a reference to another page or into a form. */
function reachesBeyond(lib: PdfLib, doc: PdfDoc, indices: readonly number[]): boolean {
  const pages = indices.map((index) => doc.getPage(index).node);
  const kept = new Set<PDFObject>(pages);
  const parent = lib.PDFName.of("Parent");
  const pending: Array<PDFObject | undefined> = pages.flatMap((page) => [
    ...page.entries().flatMap(([key, value]) => (key === parent ? [] : [value])),
    // Attributes the page inherits from the tree are copied with it.
    ...lib.PDFPageLeaf.InheritableEntries.map((name) =>
      page.getInheritableAttribute(lib.PDFName.of(name))
    )
  ]);
  const seen = new Set<PDFObject>();
  while (pending.length) {
    let object = pending.pop();
    if (object instanceof lib.PDFRef) object = doc.context.lookup(object);
    if (!object || seen.has(object)) continue;
    seen.add(object);
    if (object instanceof lib.PDFPageLeaf) {
      if (!kept.has(object)) return true;
    } else if (object instanceof lib.PDFPageTree) return true;
    else if (object instanceof lib.PDFDict) {
      const widget = object.get(lib.PDFName.of("Subtype")) === lib.PDFName.of("Widget");
      if (widget || object.get(lib.PDFName.of("FT"))) return true;
      pending.push(...object.values());
    } else if (object instanceof lib.PDFArray) pending.push(...object.asArray());
    else if (object instanceof lib.PDFStream) pending.push(object.dict);
    else if (object instanceof lib.PDFInvalidObject) pending.push(...rawReferences(lib, object));
  }
  return false;
}

/**
 * Makes new documents from pages of `doc`, at the 0-based `indices` in that
 * order. Copying follows links and form fields: where the kept pages name
 * something beyond them, the other pages are first removed from a copy of the
 * source, so none travels along. That copy costs a save and a load of the whole
 * document, so it is made only then, from bytes saved once.
 */
export function pageExtractor(
  lib: PdfLib,
  doc: PdfDoc
): (indices: readonly number[]) => Promise<PdfDoc> {
  let saved: Promise<Uint8Array> | undefined;
  return async (indices) => {
    await doc.flush();
    const out = await lib.PDFDocument.create();
    if (!reachesBeyond(lib, doc, indices)) {
      for (const page of await out.copyPages(doc, [...indices])) out.addPage(page);
      return out;
    }
    const bytes = await (saved ??= doc.save());
    const source = await lib.PDFDocument.load(bytes, { updateMetadata: false });
    const kept = [...new Set(indices)].sort((a, b) => a - b);
    removePages(
      lib,
      source,
      source.getPageIndices().filter((index) => !kept.includes(index))
    );
    const positions = indices.map((index) => kept.indexOf(index));
    for (const page of await out.copyPages(source, positions)) out.addPage(page);
    await dropUnreachableObjects(lib, out);
    return out;
  };
}

/** A PDF date string; cutting digits out of one would leave another date. */
const PDF_DATE = /^D:\d{4}/;
/** The text of a string entry of `dict` with every occurrence of `find` cut out; false without one. */
function scrubString(lib: PdfLib, dict: PDFDict, key: PDFName, find: RegExp): boolean {
  const value = dict.lookup(key);
  if (!(value instanceof lib.PDFString || value instanceof lib.PDFHexString)) return false;
  const text = value.decodeText();
  const name = key.asString();
  if (name === "/CreationDate" || name === "/ModDate" || PDF_DATE.test(text)) return false;
  const next = text.replace(find, "");
  if (next === text) return false;
  dict.set(key, lib.PDFHexString.fromText(next));
  return true;
}

function scrubOutlineTitles(lib: PdfLib, doc: PdfDoc, find: RegExp): boolean {
  const outlines = doc.catalog.lookup(lib.PDFName.of("Outlines"));
  if (!(outlines instanceof lib.PDFDict)) return false;
  const pending: Array<PDFObject | undefined> = [outlines.lookup(lib.PDFName.of("First"))];
  const seen = new Set<PDFObject>();
  let found = false;
  while (pending.length) {
    const item = pending.pop();
    if (!(item instanceof lib.PDFDict) || seen.has(item)) continue;
    seen.add(item);
    if (scrubString(lib, item, lib.PDFName.of("Title"), find)) found = true;
    pending.push(item.lookup(lib.PDFName.of("First")), item.lookup(lib.PDFName.of("Next")));
  }
  return found;
}

/** What the document's own XMP stream says; "silent" without one. */
function catalogXmp(lib: PdfLib, doc: PdfDoc, find: RegExp): XmpVerdict {
  const xmp = doc.catalog.lookup(lib.PDFName.of("Metadata"));
  if (!(xmp instanceof lib.PDFRawStream)) return "silent";
  let bytes: Uint8Array;
  try {
    bytes = lib.decodePDFRawStream(xmp).decode();
  } catch (error) {
    noteSuppressedError("pdf-lib-remove.catalogXmp", error, "probe");
    return "unreadable";
  }
  return xmpVerdict(bytes, find);
}

/** Info entries are rewritten; an XMP stream that says the text is dropped whole. */
function scrubMetadata(
  lib: PdfLib,
  doc: PdfDoc,
  find: RegExp
): { found: boolean; unchecked: boolean } {
  let found = false;
  const info = doc.context.lookup(doc.context.trailerInfo.Info);
  if (info instanceof lib.PDFDict) {
    for (const key of info.keys()) if (scrubString(lib, info, key, find)) found = true;
  }
  const xmp = catalogXmp(lib, doc, new RegExp(find.source, "i"));
  if (xmp === "says") doc.catalog.delete(lib.PDFName.of("Metadata"));
  return { found: found || xmp === "says", unchecked: xmp === "unreadable" };
}

/**
 * Cut `find` (any case) out of what names a document beside its pages. Returns
 * the places that held it, and whether the XMP stream could not be checked.
 */
export function scrubDocumentText(
  lib: PdfLib,
  doc: PdfDoc,
  find: string
): { places: string[]; unchecked: boolean } {
  const pattern = new RegExp(escapeRegExp(find), "gi");
  const titles = scrubOutlineTitles(lib, doc, pattern);
  const metadata = scrubMetadata(lib, doc, pattern);
  const places = [
    ...(titles ? ["bookmark titles"] : []),
    ...(metadata.found ? ["document metadata"] : [])
  ];
  return { places, unchecked: metadata.unchecked };
}

/** Drop form fields whose widgets are gone, so their values go with them. */
function pruneFormFields(lib: PdfLib, doc: PdfDoc): void {
  const form = doc.catalog.lookup(lib.PDFName.of("AcroForm"));
  if (!(form instanceof lib.PDFDict)) return;
  const prune = (list: PDFObject | undefined): void => {
    if (!(list instanceof lib.PDFArray)) return;
    for (let i = list.size() - 1; i >= 0; i--) {
      const entry = list.get(i);
      const field = doc.context.lookup(entry);
      if (!field) {
        list.remove(i);
        continue;
      }
      if (!(field instanceof lib.PDFDict)) continue;
      const kids = field.lookup(lib.PDFName.of("Kids"));
      if (!(kids instanceof lib.PDFArray) || kids.size() === 0) continue;
      prune(kids);
      if (kids.size() === 0) {
        list.remove(i);
        if (entry instanceof lib.PDFRef) doc.context.delete(entry);
      }
    }
  };
  prune(form.lookup(lib.PDFName.of("Fields")));
  prune(form.lookup(lib.PDFName.of("CO")));
}

/** A tagged PDF keeps replacement and alternate text beside the pages; drop it for removed pages. */
function stripStructureText(lib: PdfLib, doc: PdfDoc, removed: ReadonlySet<PDFObject>): void {
  const root = doc.catalog.lookup(lib.PDFName.of("StructTreeRoot"));
  if (!(root instanceof lib.PDFDict)) return;
  const pageKey = lib.PDFName.of("Pg");
  const kidsOf = (element: PDFDict): PDFObject[] => {
    const kids = element.lookup(lib.PDFName.of("K"));
    if (!kids) return [];
    const list = kids instanceof lib.PDFArray ? kids.asArray() : [kids];
    return list.flatMap((kid) => doc.context.lookup(kid) ?? []);
  };
  const pending: PDFObject[] = kidsOf(root);
  const seen = new Set<PDFObject>();
  while (pending.length) {
    const element = pending.pop()!;
    if (!(element instanceof lib.PDFDict) || seen.has(element)) continue;
    seen.add(element);
    const kids = kidsOf(element);
    const onRemovedPage = [element, ...kids].some(
      (node) => node instanceof lib.PDFDict && removed.has(node.get(pageKey) as PDFRef)
    );
    if (onRemovedPage) for (const key of STRUCT_TEXT_KEYS) element.delete(lib.PDFName.of(key));
    pending.push(...kids);
  }
}

/** The references spelled in an object the parser kept as raw bytes. */
function rawReferences(lib: PdfLib, object: PDFObject): PDFRef[] {
  const bytes = new Uint8Array(object.sizeInBytes());
  object.copyBytesInto(bytes, 0);
  const text = Buffer.from(bytes).toString("latin1");
  return [...text.matchAll(/(\d+)\s+(\d+)\s+R(?![A-Za-z])/g)].map((m) =>
    lib.PDFRef.of(Number(m[1]), Number(m[2]))
  );
}

/** Delete every object the trailer no longer reaches; call right before saving. */
export async function dropUnreachableObjects(lib: PdfLib, doc: PdfDoc): Promise<void> {
  // Pending fonts and images are only written on flush; they must exist before the walk.
  await doc.flush();
  const { Root, Info, Encrypt, ID } = doc.context.trailerInfo;
  const pending: Array<PDFObject | undefined> = [Root, Info, Encrypt, ID];
  const reached = new Set<PDFObject>();
  while (pending.length) {
    const object = pending.pop();
    if (!object || reached.has(object)) continue;
    reached.add(object);
    if (object instanceof lib.PDFRef) pending.push(doc.context.lookup(object));
    else if (object instanceof lib.PDFDict) pending.push(...object.values());
    else if (object instanceof lib.PDFArray) pending.push(...object.asArray());
    else if (object instanceof lib.PDFStream) pending.push(object.dict);
    else if (object instanceof lib.PDFInvalidObject) pending.push(...rawReferences(lib, object));
  }
  for (const [ref] of doc.context.enumerateIndirectObjects()) {
    if (!reached.has(ref)) doc.context.delete(ref);
  }
}
