/**
 * Taking pages out of a document for good. A PDF writer saves every object it
 * holds, so unlinking a page from the page tree leaves its content in the file:
 * the page, its annotations and its form fields are deleted here, and the save
 * keeps only what the trailer still reaches. A reference left behind (a link or
 * bookmark to a removed page) then points at nothing, which readers treat as null.
 */

import type { PDFDict, PDFObject, PDFRef } from "@cantoo/pdf-lib";

import type { PdfDoc, PdfLib } from "./pdf-lib-common.js";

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
