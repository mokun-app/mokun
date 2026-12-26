import { withLineEnding } from "./text-file-codec.js";
import {
  stripEditChromeDetailed,
  stripPairedEditChrome,
  type EditChromeClass
} from "./edit-chrome.js";
import {
  buildFailurePreview,
  countOccurrences,
  describeEditedRegion,
  occurrenceLineNumbers,
  diagnoseMiss,
  type MissMismatch
} from "./replace-diagnosis.js";
import {
  type ReplaceStrategy,
  type Replacer,
  DEFAULT_REPLACE_CASCADE,
  type ReplaceOptions,
  toLf,
  applyExact
} from "./replace-strategies.js";

/**
 * Search/replace cascade for workspace_replace.
 *
 * Inspired by Aider's flexible_search_and_replace ladder:
 * exact → EOL normalize → punctuation fold → line-trim (indent-tolerant) →
 * indent-flex → unique fragment → block anchors.
 *
 * Deliberately omits Levenshtein / aggressive DMP fuzzy matching: Aider
 * disabled those because SEARCH blocks that omit semantically significant
 * lines silently delete them when fuzzy-matched. Whitespace tolerance and
 * one-for-one typographic punctuation are the safe classes for local models;
 * semantic fuzzy is not.
 */

export { replaceLiteral } from "./literal-string.js";
export {
  stripEditChromeDetailed,
  stripReadLinePrefixes,
  stripReplaceEditChrome,
  stripUnifiedDiffPrefixes,
  type EditChromeClass
} from "./edit-chrome.js";
export {
  buildFailurePreview,
  describeEditedRegion,
  findLineTrimWindows,
  findSuggestedOldString,
  revealWhitespace
} from "./replace-diagnosis.js";

export interface ReplaceSuccess {
  ok: true;
  content: string;
  strategy: ReplaceStrategy;
  occurrences: number;
  /** Chrome classes stripped from old_string (and paired on new_string) to match. */
  strippedChrome?: EditChromeClass[];
  /**
   * The resulting file lines around the edit, for every non-exact strategy —
   * a tolerant match must show the model what it actually changed.
   */
  editedRegion?: { startLine: number; text: string };
}

export interface ReplaceFailure {
  ok: false;
  kind: "not_found" | "ambiguous";
  occurrences: number;
  diagnosis: string;
  preview: string;
  /** Exact file span to paste as old_string when a unique near window exists. */
  suggestedOldString?: string;
  /** First needle line that diverges from the closest window, when the first line matched once. */
  mismatch?: MissMismatch;
}

export type ReplaceAttempt = ReplaceSuccess | ReplaceFailure;

/** Match lines listed in an ambiguous-needle diagnosis before eliding the rest. */
const AMBIGUOUS_LINES_LISTED = 12; // @provenance cap

/**
 * Several matches without `replace_all` fail for every edit tool and every
 * serving class (fidelity: the harness never guesses which copy was meant).
 * The diagnosis names the lines so the model can widen the needle or opt in.
 */
function ambiguousNeedleFailure(content: string, needle: string, count: number): ReplaceFailure {
  const lines = occurrenceLineNumbers(content, needle);
  const listed = lines.slice(0, AMBIGUOUS_LINES_LISTED).join(", ");
  const more =
    lines.length > AMBIGUOUS_LINES_LISTED ? `, … (+${lines.length - AMBIGUOUS_LINES_LISTED})` : "";
  return {
    ok: false,
    kind: "ambiguous",
    occurrences: count,
    diagnosis:
      `old_string matched ${count} times (lines ${listed}${more}). Set replace_all: true to change ` +
      "every occurrence, or extend old_string with surrounding lines so it appears once.",
    preview: buildFailurePreview(content, needle)
  };
}

/** At least one CRLF and no bare LF: LF text restores to these bytes exactly. */
function isUniformlyCrlf(content: string): boolean {
  return content.includes("\r\n") && !/(?<!\r)\n/.test(content);
}

/**
 * Cascade through replacers. Enforces uniqueness unless replaceAll is set.
 * A CRLF file is matched and rebuilt as LF text, so no strategy can leave a
 * bare LF in it.
 */
export function cascadeReplace(
  content: string,
  oldText: string,
  newText: string,
  replacers: Replacer[] = DEFAULT_REPLACE_CASCADE,
  options: ReplaceOptions = {}
): ReplaceAttempt {
  if (!isUniformlyCrlf(content)) {
    return cascadeWithChrome(content, oldText, newText, replacers, options);
  }
  const lfContent = content.replace(/\r\n/g, "\n");
  const attempt = cascadeWithChrome(lfContent, toLf(oldText), toLf(newText), replacers, options);
  if (!attempt.ok) return attempt;
  // A needle that spells its breaks unlike the file matched through line endings.
  const viaEol = attempt.strategy === "simple" && !content.includes(oldText);
  const reported = viaEol ? withEditedRegion(lfContent, { ...attempt, strategy: "eol" }) : attempt;
  return reported.ok
    ? { ...reported, content: withLineEnding(reported.content, "\r\n") }
    : reported;
}

function cascadeWithChrome(
  content: string,
  oldText: string,
  newText: string,
  replacers: Replacer[],
  options: ReplaceOptions
): ReplaceAttempt {
  // The model's bytes first: `- item` lists and `+`/`-` prose are real content.
  const raw = cascadeReplaceVerbatim(content, oldText, newText, replacers, options);
  if (raw.ok || raw.kind === "ambiguous") return withEditedRegion(content, raw);

  // Models paste workspace_read `N: ` prefixes or unified-diff `+/-` into
  // needles. Only after the verbatim needle missed, retry with the chrome
  // stripped — and strip new_string only by the classes the needle needed.
  const stripped = stripEditChromeDetailed(oldText);
  if (stripped.classes.size === 0) return raw;
  const pairedNew = stripPairedEditChrome(newText, stripped.classes);
  const retry = cascadeReplaceVerbatim(content, stripped.text, pairedNew, replacers, options);
  if (!retry.ok) return retry;
  return withEditedRegion(content, { ...retry, strippedChrome: [...stripped.classes] });
}

/** Attach the resulting lines around the change for every non-exact match. */
function withEditedRegion(before: string, attempt: ReplaceAttempt): ReplaceAttempt {
  if (!attempt.ok) return attempt;
  if (attempt.strategy === "simple" && !attempt.strippedChrome) return attempt;
  const region = describeEditedRegion(before, attempt.content);
  return region ? { ...attempt, editedRegion: region } : attempt;
}

function cascadeReplaceVerbatim(
  content: string,
  normalizedOld: string,
  normalizedNew: string,
  replacers: Replacer[],
  options: ReplaceOptions
): ReplaceAttempt {
  const replaceAll = options.replaceAll === true;
  const exactCount = countOccurrences(content, normalizedOld);
  // A span that differs only in how its lines break is a match like any other.
  const lfContent = toLf(content);
  const lfOld = toLf(normalizedOld);
  const count = Math.max(exactCount, countOccurrences(lfContent, lfOld));

  if (count > 1 && !replaceAll) {
    return ambiguousNeedleFailure(lfContent, lfOld, count);
  }

  if (exactCount >= 1 && exactCount === count) {
    const next = applyExact(content, normalizedOld, normalizedNew, replaceAll);
    if (next !== null) {
      return {
        ok: true,
        content: next,
        strategy: "simple",
        occurrences: exactCount
      };
    }
  }

  for (const replacer of replacers) {
    if (replacer.name === "simple") continue;
    const result = replacer.replace(content, normalizedOld, normalizedNew, { replaceAll });
    if (result !== null) {
      return {
        ok: true,
        content: result,
        strategy: replacer.name,
        occurrences: replacer.name === "eol" ? count : 1
      };
    }
  }

  const miss = diagnoseMiss(content, normalizedOld);
  return {
    ok: false,
    kind: "not_found",
    occurrences: 0,
    diagnosis: miss.diagnosis,
    preview: buildFailurePreview(content, normalizedOld),
    ...(miss.suggestedOldString !== undefined
      ? { suggestedOldString: miss.suggestedOldString }
      : {}),
    ...(miss.mismatch ? { mismatch: miss.mismatch } : {})
  };
}
