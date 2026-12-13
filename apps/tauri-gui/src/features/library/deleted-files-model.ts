/**
 * A project's recently-deleted files (`listDeletedProjectFiles`): deleting a kept file moves it into
 * the project's store until `expiresAt`. The retention is the runtime's; the client shows its date.
 */

import { isRecord } from "../../domain/is-record.js";
import { readLibraryOrigin, type LibraryOrigin } from "./library-origin.js";

export interface DeletedFile {
  id: string;
  /** `library/<name>`: where it sat. */
  ref: string;
  name: string;
  /** ms epoch */
  deletedAt: number;
  /** ms epoch: when the runtime drops it for good. */
  expiresAt: number;
  origin?: LibraryOrigin;
  /** The chat that kept it. */
  keptBy?: string;
}

function time(value: unknown): number | null {
  const ms = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(ms) ? ms : null;
}

/** A `listDeletedProjectFiles` answer; null for a failure or a malformed payload. */
export function readDeletedFiles(result: unknown): DeletedFile[] | null {
  if (!isRecord(result) || result.success !== true || !Array.isArray(result.entries)) return null;
  return result.entries.flatMap((value): DeletedFile[] => {
    if (!isRecord(value)) return [];
    const { id, ref, name } = value;
    const deletedAt = time(value.deletedAt);
    const expiresAt = time(value.expiresAt);
    if (typeof id !== "string" || typeof ref !== "string" || typeof name !== "string") return [];
    if (deletedAt === null || expiresAt === null) return [];
    const origin = readLibraryOrigin(value.origin);
    return [
      {
        id,
        ref,
        name,
        deletedAt,
        expiresAt,
        ...(origin ? { origin } : {}),
        ...(typeof value.keptBy === "string" && value.keptBy ? { keptBy: value.keptBy } : {})
      }
    ];
  });
}
