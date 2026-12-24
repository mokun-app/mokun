/**
 * What a PDF's XMP packet says about a searched text. Only element text and
 * attribute values count: names, namespaces and timestamps are markup. A packet
 * that cannot be decoded or parsed is told apart from one that does not say it,
 * so a redaction never claims to have checked what it could not read. The macOS
 * helper reads packets by the same rules.
 */

import { trimEnds } from "../../utils/char-trim.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { decodeXmlEntities } from "../../utils/xml-lite.js";

export type XmpVerdict = "says" | "silent" | "unreadable";

/** A timestamp as XMP writes it; cutting digits out of one would leave another date. */
const XMP_TIMESTAMP = /^\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:?\d\d)?$/;
/** Comments, processing instructions, CDATA sections and tags; what lies between is text. */
const MARKUP =
  /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([^\s/<>!?=]+)((?:\s+[^\s=<>/]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/g;
const ATTRIBUTE = /([^\s=<>/]+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/g;
const BARE_AMPERSAND = /&(?!(?:#\d+|#x[0-9a-fA-F]+|amp|lt|gt|quot|apos);)/;
const DECLARED_ENCODINGS = ["utf-8", "utf-16", "utf-32", "us-ascii"];

type Encoding = "utf-8" | "utf-16le" | "utf-16be" | "utf-32le" | "utf-32be";

/** Told by the byte order mark, else by where the NULs of the first character stand. */
function packetEncoding(bytes: Uint8Array): Encoding {
  const [a = 1, b = 1, c = 1, d = 1] = bytes;
  if (a === 0 && b === 0) return "utf-32be";
  if ((a === 0xff && b === 0xfe && c === 0 && d === 0) || (b === 0 && c === 0 && d === 0))
    return "utf-32le";
  if ((a === 0xfe && b === 0xff) || a === 0) return "utf-16be";
  if ((a === 0xff && b === 0xfe) || b === 0) return "utf-16le";
  return "utf-8";
}

function utf32Text(bytes: Uint8Array, littleEndian: boolean): string | null {
  if (bytes.length % 4) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const characters: string[] = [];
  for (let at = 0; at < bytes.length; at += 4) {
    const code = view.getUint32(at, littleEndian);
    if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return null;
    characters.push(String.fromCodePoint(code));
  }
  return characters.join("").replace(/^\uFEFF/, "");
}

/** The packet's text in one of the encodings XMP permits, without its byte order mark. */
function packetText(bytes: Uint8Array): string | null {
  const encoding = packetEncoding(bytes);
  if (encoding === "utf-32le" || encoding === "utf-32be")
    return utf32Text(bytes, encoding === "utf-32le");
  if (encoding !== "utf-8" && bytes.length % 2) return null;
  const swapped = encoding === "utf-16be" ? Buffer.from(bytes).swap16() : bytes;
  try {
    const label = encoding === "utf-8" ? "utf-8" : "utf-16le";
    return new TextDecoder(label, { fatal: true }).decode(swapped);
  } catch (error) {
    // Bytes the encoding does not allow: the caller reports the packet as not checked.
    noteSuppressedError("pdf-xmp.packetText", error, "probe");
    return null;
  }
}

/** Every text node and attribute value of a well-formed packet; null for any other text. */
function packetValues(xml: string): string[] | null {
  const values: string[] = [];
  const open: string[] = [];
  let roots = 0;
  let end = 0;
  const text = (raw: string): boolean => {
    if (!raw.trim()) return true;
    if (!open.length || raw.includes("<") || BARE_AMPERSAND.test(raw)) return false;
    values.push(decodeXmlEntities(raw));
    return true;
  };
  for (const match of xml.matchAll(MARKUP)) {
    const [markup, cdata, closing, name, attributes = "", selfClosing] = match;
    if (!text(xml.slice(end, match.index))) return null;
    end = match.index + markup.length;
    if (cdata !== undefined) values.push(cdata);
    if (name === undefined) continue;
    if (closing) {
      if (open.pop() !== name) return null;
      continue;
    }
    if (!open.length && ++roots > 1) return null;
    if (!selfClosing) open.push(name);
    for (const [, key = "", double, single] of attributes.matchAll(ATTRIBUTE)) {
      const value = double ?? single ?? "";
      if (BARE_AMPERSAND.test(value)) return null;
      if (key !== "xmlns" && !key.startsWith("xmlns:")) values.push(decodeXmlEntities(value));
    }
  }
  return roots === 1 && !open.length && text(xml.slice(end)) ? values : null;
}

/**
 * `find` must not be global. XMP never needs a document type, and one can
 * declare entities that stand for any text, so such a packet counts as unread.
 */
export function xmpVerdict(bytes: Uint8Array, find: RegExp): XmpVerdict {
  const decoded = packetText(bytes);
  if (decoded === null) return "unreadable";
  // Packets are padded with white space and NULs.
  const xml = trimEnds(decoded, "\0", true);
  if (!xml) return "silent";
  if (xml.includes("<!DOCTYPE")) return "unreadable";
  const declared = /^<\?xml\s[^>]*?encoding\s*=\s*["']([^"']*)/.exec(xml)?.[1]?.toLowerCase();
  if (declared && !DECLARED_ENCODINGS.some((name) => declared.startsWith(name)))
    return "unreadable";
  const values = packetValues(xml);
  if (!values) return "unreadable";
  const says = values.some((value) => !XMP_TIMESTAMP.test(value.trim()) && find.test(value));
  return says ? "says" : "silent";
}
