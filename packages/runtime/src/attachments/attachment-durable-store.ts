/**
 * Durable, content-addressed attachment storage.
 *
 * Every admitted attachment gets a copy the runtime owns — in chat mode under
 * the chat project's `uploads/<folder>/`, in code mode under the harness-owned
 * `.mokun/attachments/<sessionId>/`. Client temp files (`$TMPDIR`, companion
 * base64 decodes, drag-promise folders) are never referenced after admission,
 * so resume / regenerate / edit / thumbnails keep working after the OS cleans
 * its temp directories.
 *
 * Identity is the sha256 of the bytes: re-admitting a file that already lives
 * in the store (regenerate, edit, resume) reuses it in place instead of
 * minting `name (2).pdf` copies.
 */

import { realpathSync } from "node:fs";
import { lstat, stat } from "node:fs/promises";
import path from "node:path";
import { isPathInside } from "@mokun/core";

import { copyFileWithUniqueName, safeUploadFilename } from "../chat/upload-files.js";
import { hashFileSha256 } from "../tools/document/source-admission.js";
import type { AttachmentClassification } from "./attachment-classify.js";
import {
  ATTACHMENT_LIMITS,
  AttachmentAdmissionError,
  formatAttachmentBytes
} from "./attachment-limits.js";

export interface AttachmentStoreLayout {
  /** Directory new copies for this session land in (created on demand). */
  resolveDirectory(sessionId: string): string;
  /** Roots whose files are already runtime-owned and may be reused in place. */
  managedRoots(): string[];
}

export interface DurableCopyResult {
  storedPath: string;
  sourceHash: string;
  bytes: number;
  /** True when no new bytes were written (already managed or hash-matched). */
  reused: boolean;
}

export interface SourceFacts {
  bytes: number;
}

/** Regular, non-empty, within the per-file cap — the first gate for every source. */
export async function assertAdmissibleSource(sourcePath: string): Promise<SourceFacts> {
  let info;
  try {
    info = await lstat(sourcePath);
    if (info.isSymbolicLink()) info = await stat(sourcePath);
  } catch {
    throw new AttachmentAdmissionError(
      "attachment_missing",
      `The file ${path.basename(sourcePath)} could not be found.`
    );
  }
  if (!info.isFile()) {
    throw new AttachmentAdmissionError(
      "attachment_not_regular_file",
      `${path.basename(sourcePath)} is not a regular file — attach folders as a working folder instead.`
    );
  }
  if (info.size === 0) {
    throw new AttachmentAdmissionError(
      "attachment_empty",
      `${path.basename(sourcePath)} is empty.`
    );
  }
  if (info.size > ATTACHMENT_LIMITS.maxFileBytes) {
    throw new AttachmentAdmissionError(
      "attachment_too_large",
      `${path.basename(sourcePath)} is ${formatAttachmentBytes(info.size)} — the limit is ${formatAttachmentBytes(ATTACHMENT_LIMITS.maxFileBytes)} per file.`
    );
  }
  return { bytes: info.size };
}

function realpathOrSelf(filePath: string): string {
  try {
    return realpathSync(filePath);
  } catch {
    return path.resolve(filePath);
  }
}

export function isInsideManagedRoot(filePath: string, roots: readonly string[]): boolean {
  const resolved = realpathOrSelf(filePath);
  return roots.some((root) => {
    const base = realpathOrSelf(root);
    return isPathInside(base, resolved);
  });
}

/** Display label → on-disk name, correcting an extension the content contradicts. */
export function durableFilename(label: string, classification: AttachmentClassification): string {
  const safe = safeUploadFilename(label, `attachment${classification.canonicalExtension}`);
  if (!classification.extensionMismatch || !classification.canonicalExtension) return safe;
  const parsed = path.parse(safe);
  return `${parsed.name || "attachment"}${classification.canonicalExtension}`;
}

/** True when `candidate` is a regular file with exactly these bytes. */
async function holdsSameBytes(candidate: string, bytes: number, sha256: string): Promise<boolean> {
  try {
    const info = await stat(candidate);
    return info.isFile() && info.size === bytes && (await hashFileSha256(candidate)) === sha256;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

export async function storeDurableCopy(input: {
  sessionId: string;
  sourcePath: string;
  label: string;
  classification: AttachmentClassification;
  layout: AttachmentStoreLayout;
  /** Session-scoped hash → stored path index kept by the registry. */
  hashIndex: Map<string, string>;
  /** Below the session directory, e.g. the hidden folder of picked references. */
  subdirectory?: string;
  /** Copy even a file inside a managed root (a source another process prunes). */
  copyManaged?: boolean;
}): Promise<DurableCopyResult> {
  const facts = await assertAdmissibleSource(input.sourcePath);
  const sourceHash = await hashFileSha256(input.sourcePath);

  if (!input.copyManaged && isInsideManagedRoot(input.sourcePath, input.layout.managedRoots())) {
    const storedPath = path.resolve(input.sourcePath);
    input.hashIndex.set(sourceHash, storedPath);
    return { storedPath, sourceHash, bytes: facts.bytes, reused: true };
  }

  const known = input.hashIndex.get(sourceHash);
  if (known) {
    if (await holdsSameBytes(known, facts.bytes, sourceHash)) {
      return { storedPath: known, sourceHash, bytes: facts.bytes, reused: true };
    }
    input.hashIndex.delete(sourceHash);
  }

  const base = input.layout.resolveDirectory(input.sessionId);
  const directory = input.subdirectory ? path.join(base, input.subdirectory) : base;
  const filename = durableFilename(input.label, input.classification);
  const sameName = path.join(directory, filename);
  if (await holdsSameBytes(sameName, facts.bytes, sourceHash)) {
    input.hashIndex.set(sourceHash, sameName);
    return { storedPath: sameName, sourceHash, bytes: facts.bytes, reused: true };
  }

  const root = input.layout
    .managedRoots()
    .find((candidate) => !path.relative(candidate, directory).startsWith(".."));
  const storedPath = copyFileWithUniqueName(input.sourcePath, directory, filename, undefined, root);
  input.hashIndex.set(sourceHash, storedPath);
  return { storedPath, sourceHash, bytes: facts.bytes, reused: false };
}
