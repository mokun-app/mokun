/**
 * The handle (`@name`) offered for a title. Language-free: Unicode
 * decomposition drops the marks, a few letters that do not decompose are folded
 * by character, everything else that is not an ASCII letter or digit separates
 * words. A title with no Latin letters gets the neutral fallback.
 */

import { AGENT_NAME_MAX_CHARS, isValidAgentName } from "../sub-agent/agent-definitions.js";
import { trimEnds, trimTrailing } from "../../utils/char-trim.js";

const FALLBACK_HANDLE = "agent";

/** Letters that Unicode decomposition leaves whole, folded to their ASCII spelling. */
const FOLDED: Readonly<Record<string, string>> = {
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  đ: "d",
  ł: "l"
};

function slug(title: string): string {
  const folded = title
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[ßæœøđł]/gu, (letter) => FOLDED[letter] ?? "");
  return trimTrailing(
    trimEnds(folded.replace(/[^a-z0-9]+/g, "-"), "-").slice(0, AGENT_NAME_MAX_CHARS - 4),
    "-"
  );
}

/** A valid handle for `title` that none of `taken` (compared case-insensitively) already uses. */
export function suggestAgentHandle(title: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((name) => name.toLowerCase()));
  const base = slug(title);
  const stem = isValidAgentName(base) ? base : FALLBACK_HANDLE;
  if (!used.has(stem)) return stem;
  for (let n = 2; ; n += 1) {
    const candidate = `${stem}-${n}`;
    if (!used.has(candidate)) return candidate;
  }
}
