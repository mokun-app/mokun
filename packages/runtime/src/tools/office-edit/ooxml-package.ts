/**
 * A mutable OOXML package for surgical edits: parts are read with the document plane's zip bounds, only the
 * parts an op touches are rewritten, and every other part — charts, pivots,
 * VBA, embeddings, custom XML — goes back byte-identical. This is what makes
 * editing a foreign file safe without a library round-trip.
 */

import { strFromU8, strToU8, zipSync, type Zippable } from "fflate";

import { openZip, openZipBytes, type ZipParts } from "../document/zip-read.js";

export class OoxmlPackage {
  private readonly parts = new Map<string, Uint8Array>();
  private readonly dirty = new Set<string>();

  private constructor(entries: Array<[string, Uint8Array]>) {
    for (const [name, bytes] of entries) this.parts.set(name, bytes);
  }

  static async open(source: string | Uint8Array): Promise<OoxmlPackage> {
    return OoxmlPackage.fromZip(await openZip(source, () => true));
  }

  /** `open` for bytes in memory, for a caller that cannot wait. */
  static openBytes(source: Uint8Array): OoxmlPackage {
    return OoxmlPackage.fromZip(openZipBytes(source, () => true));
  }

  private static fromZip(zip: ZipParts): OoxmlPackage {
    return new OoxmlPackage(
      zip.names.flatMap((name) => {
        const bytes = zip.bytes(name);
        return bytes ? [[name, bytes] as [string, Uint8Array]] : [];
      })
    );
  }

  names(): string[] {
    return [...this.parts.keys()];
  }

  has(name: string): boolean {
    return this.parts.has(name);
  }

  bytes(name: string): Uint8Array | null {
    return this.parts.get(name) ?? null;
  }

  text(name: string): string | null {
    const bytes = this.parts.get(name);
    return bytes ? strFromU8(bytes) : null;
  }

  setText(name: string, xml: string): void {
    this.parts.set(name, strToU8(xml));
    this.dirty.add(name);
  }

  setBytes(name: string, bytes: Uint8Array): void {
    this.parts.set(name, bytes);
    this.dirty.add(name);
  }

  remove(name: string): void {
    if (this.parts.delete(name)) this.dirty.add(name);
  }

  changed(): boolean {
    return this.dirty.size > 0;
  }

  /** Zip again; untouched parts keep their exact bytes. */
  toBuffer(options: { level?: 0 | 6 } = {}): Buffer {
    const files: Zippable = {};
    for (const [name, bytes] of this.parts) files[name] = [bytes, { level: options.level ?? 6 }];
    return Buffer.from(zipSync(files));
  }

  /** Relationships of a part (`word/document.xml` → `word/_rels/document.xml.rels`). */
  relsPath(part: string): string {
    const slash = part.lastIndexOf("/");
    return `${part.slice(0, slash + 1)}_rels/${part.slice(slash + 1)}.rels`;
  }

  /** Add a relationship; returns its new id. */
  addRelationship(part: string, type: string, target: string): string {
    const rels = this.relsPath(part);
    const xml =
      this.text(rels) ??
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
    const used = new Set([...xml.matchAll(/Id="rId(\d+)"/g)].map((m) => Number(m[1])));
    let n = 1;
    while (used.has(n)) n += 1;
    const id = `rId${n}`;
    this.setText(
      rels,
      xml.replace(
        "</Relationships>",
        `<Relationship Id="${id}" Type="${type}" Target="${target}"/></Relationships>`
      )
    );
    return id;
  }

  /** Ensure a content-type override for a part. */
  ensureOverride(part: string, contentType: string): void {
    const xml = this.text("[Content_Types].xml") ?? "";
    if (xml.includes(`PartName="/${part}"`)) return;
    this.setText(
      "[Content_Types].xml",
      xml.replace(
        "</Types>",
        `<Override PartName="/${part}" ContentType="${contentType}"/></Types>`
      )
    );
  }
}

export { escapeXml } from "../document/xml-lite.js";

export function unescapeXml(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}
