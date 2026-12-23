/** Page-structure ops of the portable PDF engine: merge, delete, reorder, rotate, extract. */

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { pageNumbers, type Raw, type PdfOpRun } from "./pdf-lib-common.js";
import { removePages } from "./pdf-lib-remove.js";

/** Append the pages of other PDFs. */
export async function opMerge({ lib, doc, op, fail, changes }: PdfOpRun): Promise<void> {
  const { PDFDocument } = lib;
  let added = 0;
  const paths = Array.isArray(op.paths) ? op.paths.map(String) : [];
  for (const input of paths) {
    try {
      const other = await PDFDocument.load(new Uint8Array(await readFile(input)));
      const wanted = pageNumbers(op.pages, other.getPageCount());
      const indices = (wanted.length ? wanted : other.getPageIndices().map((i) => i + 1)).map(
        (p) => p - 1
      );
      for (const page of await doc.copyPages(other, indices)) {
        doc.addPage(page);
        added += 1;
      }
    } catch {
      fail(`cannot open ${path.basename(input)} (missing or password-protected)`);
    }
  }
  if (added) changes.push(`appended ${added} page(s) from ${paths.length} file(s)`);
  return;
}

/** Remove pages, never all of them. */
export function opDeletePages({ lib, doc, op, count, fail, changes }: PdfOpRun): void {
  const pages = [...new Set(pageNumbers(op.pages, count))];
  if (!pages.length || pages.length >= count) {
    fail(pages.length ? "cannot delete every page" : "no valid pages given");
    return;
  }
  removePages(
    lib,
    doc,
    pages.map((p) => p - 1)
  );
  changes.push(`deleted page(s) ${pages.sort((x, y) => x - y).join(", ")}`);
  return;
}

/**
 * Rebuild the page order from a full permutation. The page objects move, never
 * copies of them, so links and form fields stay on their pages.
 */
export function opReorder({ lib, doc, op, count, fail, changes }: PdfOpRun): void {
  const order = pageNumbers(op.order, count);
  if (order.length !== count || new Set(order).size !== count) {
    fail(`order must list every page 1…${count} exactly once`);
    return;
  }
  const pages = doc.getPages();
  for (const { node } of pages) {
    // Attributes inherited from the page tree would be lost under a new parent.
    for (const name of lib.PDFPageLeaf.InheritableEntries) {
      const key = lib.PDFName.of(name);
      const value = node.getInheritableAttribute(key);
      if (!node.get(key) && value) node.set(key, value);
    }
  }
  // One page moves at a time: the page tree cannot be emptied and refilled.
  order.forEach((p, to) => {
    const page = pages[p - 1]!;
    const from = doc.getPages().findIndex((current) => current.ref === page.ref);
    if (from === to) return;
    doc.removePage(from);
    // `removePage` also deletes the page object, which this one keeps.
    doc.context.assign(page.ref, page.node);
    doc.insertPage(to, page);
  });
  changes.push(`pages reordered: ${order.join(",")}`);
}

/** Rotate pages by a multiple of 90 degrees. */
export function opRotate({ lib, doc, op, count, fail, changes }: PdfOpRun): void {
  const { degrees } = lib;
  const angle = Number(op.degrees ?? 90);
  if (!Number.isFinite(angle) || angle % 90 !== 0) {
    fail("degrees must be a multiple of 90");
    return;
  }
  const pages = pageNumbers(op.pages ?? `1-${count}`, count);
  for (const p of pages) {
    const page = doc.getPage(p - 1);
    page.setRotation(degrees((((page.getRotation().angle + angle) % 360) + 360) % 360));
  }
  changes.push(`rotated ${pages.length} page(s) by ${angle}°`);
  return;
}

/** `extract_pages` and `split`: write page ranges to new files, leaving the source untouched. */
export async function opExtract({
  lib,
  doc,
  op,
  name,
  count,
  fail,
  changes,
  outputs
}: PdfOpRun): Promise<void> {
  const { PDFDocument } = lib;
  const parts = name === "split" ? (Array.isArray(op.parts) ? (op.parts as Raw[]) : []) : [op];
  for (const part of parts) {
    const target = typeof part.out === "string" ? part.out : "";
    const pages = pageNumbers(part.pages, count);
    if (!target) {
      fail("missing output path");
      continue;
    }
    if (!pages.length) {
      fail(`no valid pages for ${path.basename(target)}`);
      continue;
    }
    const extract = await PDFDocument.create();
    for (const page of await extract.copyPages(
      doc,
      pages.map((p) => p - 1)
    ))
      extract.addPage(page);
    await writeFile(target, await extract.save());
    outputs.push(target);
    changes.push(`wrote pages ${pages[0]}–${pages[pages.length - 1]} to ${path.basename(target)}`);
  }
  return;
}
