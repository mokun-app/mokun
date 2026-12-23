/**
 * What a favicon may be when a client receives it: a `data:` URL of a small
 * raster image, recognised by its leading bytes (never by the server's
 * Content-Type). SVG is recognised here too, but only so it can be rasterized
 * before it is offered.
 */

import { noteSuppressedError } from "../../utils/unknown-error.js";
import { localOriginKey } from "./browser-pane-dev-origins.js";

/**
 * Largest favicon offered, decoded: a tab strip entry, not a picture.
 * @provenance cap
 */
export const FAVICON_MAX_BYTES = 8 * 1024;

/**
 * Largest SVG source read for rasterizing.
 * @provenance cap
 */
export const FAVICON_SVG_MAX_BYTES = 64 * 1024;

export type FaviconMime = "image/png" | "image/x-icon" | "image/jpeg" | "image/gif" | "image/webp";

export type FaviconKind = { kind: "raster"; mime: FaviconMime } | { kind: "svg" };

const DATA_URL_RE =
  /^data:image\/(?:png|x-icon|vnd\.microsoft\.icon|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

/** Longest data URL of a favicon at the cap: the base64 body plus the longest header. */
const DATA_URL_MAX_CHARS = Math.ceil(FAVICON_MAX_BYTES / 3) * 4 + 40;

function startsWith(bytes: Uint8Array, signature: readonly number[], at = 0): boolean {
  return signature.every((byte, index) => bytes[at + index] === byte);
}

function ascii(bytes: Uint8Array, from: number, to: number): string {
  return String.fromCharCode(...bytes.subarray(from, to));
}

/** What may stand before the root element, one piece per match so a run of comments has one reading. */
const PROLOGUE_PIECE = /\s+|<\?xml[^>]*\?>|<!--[\s\S]*?-->|<!doctype[^>]*>/iy;

function opensWithSvg(head: string): boolean {
  let at = 0;
  do {
    PROLOGUE_PIECE.lastIndex = at;
    if (!PROLOGUE_PIECE.test(head)) break;
    at = PROLOGUE_PIECE.lastIndex;
  } while (at < head.length);
  return /^<svg[\s>]/i.test(head.slice(at, at + 5));
}

/** Which image `bytes` are, judged by their leading bytes; null for anything else. */
export function sniffFavicon(bytes: Uint8Array): FaviconKind | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { kind: "raster", mime: "image/png" };
  }
  if (startsWith(bytes, [0x00, 0x00, 0x01, 0x00]) && bytes.length >= 6 && bytes[4]! > 0) {
    return { kind: "raster", mime: "image/x-icon" };
  }
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { kind: "raster", mime: "image/jpeg" };
  if (bytes.length >= 6 && /^GIF8[79]a$/.test(ascii(bytes, 0, 6))) {
    return { kind: "raster", mime: "image/gif" };
  }
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") {
    return { kind: "raster", mime: "image/webp" };
  }
  const head = new TextDecoder().decode(bytes.subarray(0, 1024)).replace(/^\uFEFF/, "");
  return opensWithSvg(head) ? { kind: "svg" } : null;
}

/** The data URL of a raster favicon; null when it is no accepted raster or exceeds the cap. */
export function faviconDataUrl(bytes: Uint8Array, maxBytes = FAVICON_MAX_BYTES): string | null {
  if (bytes.length === 0 || bytes.length > maxBytes) return null;
  const sniffed = sniffFavicon(bytes);
  if (sniffed?.kind !== "raster") return null;
  return `data:${sniffed.mime};base64,${Buffer.from(bytes).toString("base64")}`;
}

/** Whether `value` is a favicon data URL of an accepted raster type within the cap (a persisted value is re-checked on load). */
export function isFaviconDataUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > DATA_URL_MAX_CHARS || !DATA_URL_RE.test(value)) {
    return false;
  }
  const decoded = Buffer.from(value.slice(value.indexOf(",") + 1), "base64");
  return decoded.length <= FAVICON_MAX_BYTES && faviconDataUrl(decoded) !== null;
}

/**
 * The key a page's icon is cached under: its origin, with the loopback
 * spellings of a local dev server as one. Null for pages that have no icon
 * (files, blank tabs, errors).
 */
export function faviconOriginKey(url: string): string | null {
  const local = localOriginKey(url);
  if (local) return local;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.origin : null;
  } catch (error) {
    noteSuppressedError("browser-pane-favicon-image.originKey", error, "probe");
    return null;
  }
}
