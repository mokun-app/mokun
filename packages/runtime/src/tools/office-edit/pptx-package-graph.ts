/**
 * The relationship graph of an OOXML presentation package: what a part points
 * at, which content-type override a part has, and which parts nothing reaches
 * any more. The primitives under `pptx-slide-list.ts` and
 * `pptx-template-master.ts`.
 */

import { resolvePartPath } from "../document/zip-read.js";
import type { OoxmlPackage } from "./ooxml-package.js";

export interface Rel {
  id: string;
  type: string;
  target: string;
  external: boolean;
  /** The element as the file writes it. */
  raw: string;
}

/** One relationship element, self-closing or with a close tag. */
const RELATIONSHIP = /<Relationship\b[^>]*?(?:\/>|>\s*<\/Relationship>)/g;

/** The relationships of a part (internal and external), in file order; `""` is the package root. */
export function rels(pkg: OoxmlPackage, part: string): Rel[] {
  const xml = pkg.text(pkg.relsPath(part)) ?? "";
  return [...xml.matchAll(RELATIONSHIP)].map(([raw]) => {
    const attr = (name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(raw)?.[1] ?? "";
    return {
      id: attr("Id"),
      type: attr("Type"),
      target: attr("Target"),
      external: attr("TargetMode") === "External",
      raw
    };
  });
}

/** The part a relationship of `fromPart` points at. */
export const targetOf = (fromPart: string, rel: Rel): string =>
  resolvePartPath(fromPart, rel.target);

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The content type a part is declared with, or null. */
export function contentTypeOf(pkg: OoxmlPackage, part: string): string | null {
  const xml = pkg.text("[Content_Types].xml") ?? "";
  return (
    new RegExp(`PartName="/${escapeRegExp(part)}" ContentType="([^"]+)"`).exec(xml)?.[1] ?? null
  );
}

export function removeOverride(pkg: OoxmlPackage, part: string): void {
  const xml = pkg.text("[Content_Types].xml") ?? "";
  pkg.setText(
    "[Content_Types].xml",
    xml.replace(new RegExp(`<Override PartName="/${escapeRegExp(part)}"[^>]*/>`), "")
  );
}

/** Drop the relationships of `part` that `drop` selects; the parts they pointed at go with `dropUnreachableParts`. */
export function dropRelationships(
  pkg: OoxmlPackage,
  part: string,
  drop: (rel: Rel) => boolean
): void {
  const path = pkg.relsPath(part);
  let xml = pkg.text(path);
  if (xml === null) return;
  for (const rel of rels(pkg, part).filter(drop)) xml = xml.replace(rel.raw, "");
  pkg.setText(path, xml);
}

/**
 * Remove every part no internal relationship reaches from the package root —
 * the media, charts and embeddings only dropped slides used. A sample deck
 * used as a template otherwise carries all of them into every copy.
 */
export function dropUnreachableParts(pkg: OoxmlPackage): void {
  const reached = new Set<string>([""]);
  const queue = [""];
  while (queue.length > 0) {
    const part = queue.pop()!;
    for (const rel of rels(pkg, part)) {
      const target = targetOf(part, rel);
      if (rel.external || reached.has(target) || !pkg.has(target)) continue;
      reached.add(target);
      queue.push(target);
    }
  }
  const kept = new Set(["[Content_Types].xml", ...[...reached].map((part) => pkg.relsPath(part))]);
  for (const name of pkg.names()) {
    if (reached.has(name) || kept.has(name)) continue;
    pkg.remove(name);
    removeOverride(pkg, name);
  }
}
