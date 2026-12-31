import { graphemeCutIndex } from "../../utils/text-segmentation.js";

/**
 * Check and branch names come from the remote, so whoever can set one writes
 * into a message the run treats as the user's. Control characters (line breaks
 * included) go, the length is capped, and the value is quoted as a literal.
 * @provenance cap
 */
const MAX_REMOTE_NAME_CHARS = 80;

export function quoteRemoteName(raw: string): string {
  const flat = raw.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ").trim();
  return JSON.stringify(flat.slice(0, graphemeCutIndex(flat, MAX_REMOTE_NAME_CHARS)));
}
