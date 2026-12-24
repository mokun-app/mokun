/**
 * Shared OOXML plumbing for the docx / pptx readers: relationships, table
 * grids with spans and merges, and paragraph text.
 */

import {
  attr,
  childElements,
  firstChild,
  isElement,
  localName,
  parseXml,
  type XmlElement
} from "../../../utils/xml-lite.js";
import { relsPathFor, resolvePartPath, type ZipParts } from "../zip-read.js";

export interface Relationship {
  id: string;
  type: string;
  target: string;
  external: boolean;
}

/** Relationships of a part, targets resolved to zip paths. */
export function readRelationships(zip: ZipParts, part: string): Map<string, Relationship> {
  const rels = new Map<string, Relationship>();
  const xml = zip.text(relsPathFor(part));
  if (!xml) return rels;
  for (const rel of childElements(
    firstChild(parseXml(xml), "Relationships") ?? parseXml(""),
    "Relationship"
  )) {
    const id = attr(rel, "Id");
    const target = attr(rel, "Target");
    if (!id || !target) continue;
    const external = attr(rel, "TargetMode") === "External";
    rels.set(id, {
      id,
      type: attr(rel, "Type") ?? "",
      target: external ? target : resolvePartPath(part, target),
      external
    });
  }
  return rels;
}

export function parsePart(zip: ZipParts, part: string): XmlElement | null {
  const xml = zip.text(part);
  return xml ? parseXml(xml) : null;
}

/**
 * Build a rectangular grid from rows of cells with column spans and vertical
 * merges: a spanned/merged continuation is an empty cell (content renders once).
 */
export function buildGrid(
  rows: Array<Array<{ text: string; span: number; continueMerge: boolean }>>
): string[][] {
  const grid = rows.map((cells) => {
    const out: string[] = [];
    for (const cell of cells) {
      out.push(cell.continueMerge ? "" : cell.text);
      for (let k = 1; k < cell.span; k++) out.push("");
    }
    return out;
  });
  const width = Math.max(0, ...grid.map((row) => row.length));
  return grid.map((row) => [...row, ...Array.from({ length: width - row.length }, () => "")]);
}

/** Visit element children in document order, descending through wrapper elements. */
export function walkElements(
  element: XmlElement,
  visit: (child: XmlElement) => boolean | void
): void {
  for (const child of element.children) {
    if (!isElement(child)) continue;
    if (visit(child) === true) continue;
    walkElements(child, visit);
  }
}

/** DrawingML paragraph text (`a:p` → runs, breaks, fields). */
export function drawingParagraphText(paragraph: XmlElement): string {
  let text = "";
  walkElements(paragraph, (child) => {
    const name = localName(child.name);
    if (name === "t") {
      text += child.children.filter((c): c is string => typeof c === "string").join("");
      return true;
    }
    if (name === "br") {
      text += "\n";
      return true;
    }
    return false;
  });
  return text;
}
