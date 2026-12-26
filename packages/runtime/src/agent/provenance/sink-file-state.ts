/**
 * The state of one watched sink file: what it is on disk now (`Signature`,
 * its bytes) and what it is held against (`Anchor`).
 */

import { createHash } from "node:crypto";
import { readFileSync, statSync, type Stats } from "node:fs";

import { noteSuppressedError } from "../../utils/unknown-error.js";
import { identityOf, type FileIdentity } from "./foreign-marks.js";
import type { SinkClass } from "./sink-census.js";

/**
 * Largest sink file whose bytes are kept as its anchor (and can so be put
 * back); every instruction file, manifest and workflow is far below it.
 * @provenance cap
 */
const MAX_ANCHOR_BYTES = 1_048_576;

export interface Signature extends FileIdentity {
  size: number;
  mtimeMs: number;
  ctimeMs: number;
}

export interface Anchor {
  /** Undefined: the file did not exist. */
  bytes: Buffer | undefined;
  /** Which file held the bytes: a path that names another file now holds a replacement, not an edit. */
  identity?: FileIdentity | undefined;
  /** `Watched.hash` of the anchored state. */
  hash: string | undefined;
  /** The file existed and was too large to keep. */
  dropped?: true;
}

export interface Watched {
  sink: SinkClass;
  anchor: Anchor;
  /** Where the path led when it was anchored, for a path that was a link then. */
  linkedTo?: string | undefined;
  /** The file was seen in a folder that arrived from outside. Kept once set: its lines vouch for nothing, also once it is gone. */
  foreign?: true;
  signature: Signature | undefined;
  hash: string | undefined;
}

export function signatureOf(stat: Stats): Signature {
  const { size, mtimeMs, ctimeMs } = stat;
  return { size, mtimeMs, ctimeMs, ...identityOf(stat) };
}

export function sameSignature(a: Signature | undefined, b: Signature | undefined): boolean {
  if (!a || !b) return a === b;
  return (
    a.size === b.size &&
    a.mtimeMs === b.mtimeMs &&
    a.ctimeMs === b.ctimeMs &&
    a.ino === b.ino &&
    a.dev === b.dev
  );
}

export function statThroughLinks(abs: string): Stats | undefined {
  try {
    return statSync(abs);
  } catch (error) {
    noteSuppressedError("sink-file-state.stat", error, "probe");
    return undefined;
  }
}

/** `unreadable`: nothing can load the file as it is; it is read again once its state changes. */
export type Read = { bytes: Buffer } | { failed: "too_large" | "unreadable" };

export function readSink(abs: string, stat: Stats): Read {
  if (!stat.isFile()) return { failed: "unreadable" };
  if (stat.size > MAX_ANCHOR_BYTES) return { failed: "too_large" };
  try {
    return { bytes: readFileSync(abs) };
  } catch (error) {
    noteSuppressedError("sink-file-state.read", error, "probe");
    return { failed: "unreadable" };
  }
}

export function hashOf(read: Read, signature: Signature): string {
  // A file too large to read is told apart by its signature alone.
  return "bytes" in read
    ? createHash("sha256").update(read.bytes).digest("hex")
    : `unread:${signature.size}:${signature.mtimeMs}:${signature.ctimeMs}`;
}

export function sameFile(a: FileIdentity | undefined, b: FileIdentity | undefined): boolean {
  return a !== undefined && b !== undefined && a.dev === b.dev && a.ino === b.ino;
}

export function kindsOf(sink: SinkClass): string[] {
  return [...(sink.standing ? ["standing"] : []), ...(sink.autoRun ? [sink.autoRun] : [])];
}

export const NO_FILE: Anchor = { bytes: undefined, hash: undefined };

export function anchorOf(read: Read, hash: string | undefined, identity?: FileIdentity): Anchor {
  return "bytes" in read
    ? { bytes: read.bytes, hash, identity }
    : { bytes: undefined, hash, dropped: true };
}

export function absent(sink: SinkClass): Watched {
  return { sink, anchor: NO_FILE, signature: undefined, hash: undefined };
}
