import type { FileIndexEntry } from "./types.js";

/**
 * The entries of a symbol index that serialize within `maxBytes`, dropping the
 * largest files first (generated bundles carry the most symbols per file). A
 * dropped file stays in the live index and is re-parsed on the next start; what
 * is never written is a file the reader would refuse as too large.
 */
export function fitIndexToByteCap(
  files: ReadonlyMap<string, FileIndexEntry>,
  maxBytes: number
): { files: Record<string, FileIndexEntry>; dropped: string[] } {
  const sized = [...files].map(([rel, entry]) => ({
    rel,
    entry,
    bytes: Buffer.byteLength(JSON.stringify(entry)) + Buffer.byteLength(JSON.stringify(rel)) + 2
  }));
  let total = sized.reduce((sum, item) => sum + item.bytes, 0) + FRAME_BYTES;
  const dropped = new Set<string>();
  for (const item of [...sized].sort((a, b) => b.bytes - a.bytes)) {
    if (total <= maxBytes) break;
    dropped.add(item.rel);
    total -= item.bytes;
  }
  return {
    files: Object.fromEntries(
      sized.filter((i) => !dropped.has(i.rel)).map((i) => [i.rel, i.entry])
    ),
    dropped: [...dropped]
  };
}

/**
 * Bytes of the `{"version":1,"files":{}}` frame around the entries.
 * @provenance derived
 */
const FRAME_BYTES = 32;
