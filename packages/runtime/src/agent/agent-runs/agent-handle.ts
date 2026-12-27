/**
 * The handle (`@name`) offered for a title. Language-free: Unicode
 * decomposition drops the marks, a few letters that do not decompose are folded
 * by character, everything else that is not an ASCII letter or digit separates
 * words. A title with no Latin letters gets the neutral fallback.
 */

import {
  AGENT_NAME_MAX_CHARS,
  AGENT_NAME_CHARS_RE,
  isValidAgentName
} from "../sub-agent/agent-definitions.js";
import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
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

export type AgentHandleProblem = "empty" | "characters" | "length" | "reserved" | "taken";

/** Why `handle` cannot be saved; `taken` is compared case-insensitively. */
function handleProblem(handle: string, taken: readonly string[]): AgentHandleProblem | undefined {
  if (handle === "") return "empty";
  if (!AGENT_NAME_CHARS_RE.test(handle)) return "characters";
  if (handle.length > AGENT_NAME_MAX_CHARS) return "length";
  if (!isValidAgentName(handle)) return "reserved";
  const key = handle.toLowerCase();
  return taken.some((name) => name.toLowerCase() === key) ? "taken" : undefined;
}

export interface AgentHandleCheck {
  /** `handle` when it can be saved, else a free one near it (or near the title). */
  name: string;
  valid: boolean;
  problem?: AgentHandleProblem;
  reason?: string;
  displayPhrases?: { reason: DisplayPhrase };
}

export function checkAgentHandle(
  handle: string,
  title: string,
  taken: readonly string[]
): AgentHandleCheck {
  const problem = handleProblem(handle, taken);
  if (!problem) return { name: handle, valid: true };
  const name = suggestAgentHandle(handle || title, taken);
  // An empty field is not an error to read out; the editor already asks for a title.
  if (problem === "empty") return { name, valid: false, problem };
  const args =
    problem === "taken"
      ? { name }
      : problem === "reserved"
        ? undefined
        : { max: AGENT_NAME_MAX_CHARS };
  const reason = phrase(`handle.error.${problem}`, args);
  return {
    name,
    valid: false,
    problem,
    reason: renderBasePhrase(reason),
    displayPhrases: { reason }
  };
}
