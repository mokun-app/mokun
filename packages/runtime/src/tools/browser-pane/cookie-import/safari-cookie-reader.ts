/**
 * Safari's `Cookies.binarycookies`: magic "cook", big-endian page count and
 * page sizes, then pages of little-endian cookie records (flags, offsets of
 * domain / name / path / value C strings, expiry as seconds since 1 Jan 2001).
 * The file sits behind macOS Full Disk Access.
 */

import { readFileSync } from "node:fs";

import { isMissingPathError } from "../../../utils/unknown-error.js";
import { isAccessError, protectedAccessError } from "./browser-cookie-access.js";
import { isUsableCookie, liveExpiry } from "./browser-cookie-store-file.js";
import {
  BrowserCookieImportError,
  type BrowserCookieRead,
  type BrowserCookieSource,
  type PaneCookie
} from "./browser-cookie-types.js";

/** Seconds between the Unix epoch and Apple's reference date (1 Jan 2001). */
const MAC_EPOCH_OFFSET_SECONDS = 978_307_200; // @provenance external Apple reference date
const FLAG_SECURE = 0x1;
const FLAG_HTTP_ONLY = 0x4; // @provenance external Safari binarycookies flag bit

function cString(buffer: Buffer, start: number, end: number): string {
  if (start <= 0 || start >= end) return "";
  const stop = buffer.indexOf(0, start);
  return buffer.toString("utf8", start, stop < 0 || stop > end ? end : stop);
}

function parseRecord(record: Buffer, nowMs: number): PaneCookie | null {
  if (record.length < 56) return null;
  const flags = record.readUInt32LE(8);
  const domainAt = record.readUInt32LE(16);
  const nameAt = record.readUInt32LE(20);
  const pathAt = record.readUInt32LE(24);
  const valueAt = record.readUInt32LE(28);
  const expiry = record.readDoubleLE(40);
  const expires = liveExpiry(expiry > 0 ? expiry + MAC_EPOCH_OFFSET_SECONDS : -1, nowMs);
  if (expires === null) return null;
  const secure = (flags & FLAG_SECURE) !== 0;
  return {
    name: cString(record, nameAt, record.length),
    value: cString(record, valueAt, record.length),
    domain: cString(record, domainAt, record.length),
    path: cString(record, pathAt, record.length) || "/",
    expires,
    httpOnly: (flags & FLAG_HTTP_ONLY) !== 0,
    secure,
    // The format records no SameSite; Lax is the browsers' default.
    sameSite: "Lax"
  };
}

/** Every live cookie of one `Cookies.binarycookies` image; null for a foreign file. */
export function parseBinaryCookies(
  buffer: Buffer,
  nowMs: number = Date.now()
): PaneCookie[] | null {
  if (buffer.length < 8 || buffer.toString("latin1", 0, 4) !== "cook") return null;
  const pageCount = buffer.readUInt32BE(4);
  const sizesEnd = 8 + pageCount * 4;
  if (buffer.length < sizesEnd) return null;
  const cookies: PaneCookie[] = [];
  let pageStart = sizesEnd;
  for (let page = 0; page < pageCount; page += 1) {
    const pageSize = buffer.readUInt32BE(8 + page * 4);
    const pageEnd = Math.min(buffer.length, pageStart + pageSize);
    const body = buffer.subarray(pageStart, pageEnd);
    pageStart += pageSize;
    if (body.length < 8) continue;
    const count = body.readUInt32LE(4);
    for (let index = 0; index < count; index += 1) {
      const offsetAt = 8 + index * 4;
      if (offsetAt + 4 > body.length) break;
      const offset = body.readUInt32LE(offsetAt);
      if (offset + 4 > body.length) continue;
      const size = body.readUInt32LE(offset);
      const cookie = parseRecord(
        body.subarray(offset, Math.min(body.length, offset + size)),
        nowMs
      );
      if (cookie && isUsableCookie(cookie)) cookies.push(cookie);
    }
  }
  return cookies;
}

export function readSafariCookieStore(
  source: BrowserCookieSource,
  nowMs: number = Date.now()
): BrowserCookieRead {
  let buffer: Buffer;
  try {
    buffer = readFileSync(source.cookiesPath);
  } catch (error) {
    // Behind the privacy gate the file may also look absent.
    if (isAccessError(error) || isMissingPathError(error)) throw protectedAccessError("Safari");
    throw error;
  }
  const cookies = parseBinaryCookies(buffer, nowMs);
  if (!cookies) {
    throw new BrowserCookieImportError("unreadable", "Safari's cookie file has an unknown format.");
  }
  return { cookies, unreadable: 0 };
}
