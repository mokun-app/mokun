/**
 * Parts of the generated deck carried into a template package: free part names,
 * content types and the relationship graph a copied part brings with it.
 */

import path from "node:path";

import { resolvePartPath as resolve } from "../document/zip-read.js";
import { trimTrailing } from "../../utils/char-trim.js";
import type { OoxmlPackage } from "./ooxml-package.js";
import { contentTypeOf, rels } from "./pptx-package-graph.js";

export const REL_NOTES_MASTER =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster";

const DEFAULT_TYPES: Record<string, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  gif: "image/gif",
  svg: "image/svg+xml",
  emf: "image/x-emf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
};

export function relative(fromPart: string, toPart: string): string {
  return path.posix.relative(path.posix.dirname(fromPart), toPart);
}

export function ensureType(pkg: OoxmlPackage, part: string, type: string | null): void {
  if (type) {
    pkg.ensureOverride(part, type);
    return;
  }
  const ext = path.posix.extname(part).slice(1).toLowerCase();
  const xml = pkg.text("[Content_Types].xml") ?? "";
  if (DEFAULT_TYPES[ext] && !new RegExp(`Extension="${ext}"`, "i").test(xml)) {
    pkg.setText(
      "[Content_Types].xml",
      xml.replace(
        /(<Types[^>]*>)/,
        `$1<Default Extension="${ext}" ContentType="${DEFAULT_TYPES[ext]}"/>`
      )
    );
  }
}

export function freeName(pkg: OoxmlPackage, wanted: string): string {
  if (!pkg.has(wanted)) return wanted;
  const ext = path.posix.extname(wanted);
  const stem = trimTrailing(wanted.slice(0, wanted.length - ext.length), "0123456789");
  for (let n = 1; ; n++) if (!pkg.has(`${stem}${n}${ext}`)) return `${stem}${n}${ext}`;
}

export interface DeckTransplant {
  /** The generated deck. */
  source: OoxmlPackage;
  /** The template package being filled. */
  result: OoxmlPackage;
  /** The template's blank layout part. */
  blank: string;
  /** source part → result part */
  copied: Map<string, string>;
  notesMaster: string | null;
  notesMasterAdded: boolean;
}

/** Copy a part of the generated deck and everything it references into the result; returns its name there. */
export function copyPart(
  transplant: DeckTransplant,
  part: string,
  wanted: string,
  contextSlide?: { source: string; result: string }
): string {
  const { source, result, blank, copied } = transplant;
  const existing = copied.get(part);
  if (existing) return existing;
  const target = freeName(result, wanted);
  copied.set(part, target);
  const isXml = /\.(xml|rels)$/i.test(part);
  let relXml = source.text(source.relsPath(part));
  for (const rel of rels(source, part)) {
    if (rel.external || !relXml) continue;
    const abs = resolve(part, rel.target);
    let mapped: string;
    if (rel.type.endsWith("/slideLayout")) mapped = blank;
    else if (contextSlide && abs === contextSlide.source) mapped = contextSlide.result;
    else if (rel.type === REL_NOTES_MASTER) {
      if (!transplant.notesMaster) {
        transplant.notesMaster = copyPart(transplant, abs, "ppt/notesMasters/notesMaster1.xml");
        transplant.notesMasterAdded = true;
      }
      mapped = transplant.notesMaster;
    } else
      mapped = copyPart(
        transplant,
        abs,
        path.posix.join(path.posix.dirname(abs), path.posix.basename(abs)),
        contextSlide
      );
    relXml = relXml.replace(`Target="${rel.target}"`, `Target="${relative(target, mapped)}"`);
  }
  // XML parts as text (their relationships were rewritten above); media and embedded workbooks byte-exact.
  if (isXml) result.setText(target, source.text(part) ?? "");
  else {
    const bytes = source.bytes(part);
    if (bytes) result.setBytes(target, bytes);
  }
  if (relXml) result.setText(result.relsPath(target), relXml);
  ensureType(result, target, contentTypeOf(source, part));
  return target;
}
