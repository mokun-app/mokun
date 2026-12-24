import { replaceLiteral } from "../../utils/literal-string.js";
import { detectLineEnding, withLineEnding } from "../../utils/text-file-codec.js";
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
  findLineTrimWindows,
  leadingWs,
  splitLinesKeepLast,
  type MissMismatch
} from "./replace-diagnosis.js";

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

export { replaceLiteral } from "../../utils/literal-string.js";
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

export type ReplaceStrategy =
  | "simple"
  | "eol"
  | "punctuation-fold"
  | "line-trim"
  | "indent-flex"
  | "unique-fragment"
  | "block-anchor";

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

export interface ReplaceOptions {
  replaceAll?: boolean;
}

/** Base interface for search-and-replace strategies. */
export interface Replacer {
  name: ReplaceStrategy;
  /** Return new content, or null if this strategy cannot apply. */
  replace(
    content: string,
    oldText: string,
    newText: string,
    options?: ReplaceOptions
  ): string | null;
}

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

function applyExact(
  content: string,
  oldText: string,
  newText: string,
  replaceAll: boolean
): string | null {
  const n = countOccurrences(content, oldText);
  if (n === 0) return null;
  if (n > 1 && !replaceAll) return null;
  return replaceLiteral(content, oldText, newText, replaceAll);
}

/** Strategy 1: Exact byte match. */
export class SimpleReplacer implements Replacer {
  name: ReplaceStrategy = "simple";
  replace(content: string, oldText: string, newText: string): string | null {
    if (!content.includes(oldText)) return null;
    return replaceLiteral(content, oldText, newText);
  }
}

/** `text` with every line break spelled LF. */
function toLf(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

/** Maps ascending offsets in `toLf(content)` back onto `content`. */
function originalOffsets(content: string): (lfOffset: number) => number {
  // Where each CRLF's surviving `\n` sits in the LF text.
  const dropped = [...content.matchAll(/\r\n/g)].map((match, index) => match.index - index);
  let passed = 0;
  return (lfOffset) => {
    while (passed < dropped.length && dropped[passed]! < lfOffset) passed++;
    return lfOffset + passed;
  };
}

/**
 * Strategy 2: Match with CRLF ↔ LF normalized on both sides. Only the matched
 * spans change; their replacement takes the file's dominant line ending.
 */
export class EolReplacer implements Replacer {
  name: ReplaceStrategy = "eol";
  replace(
    content: string,
    oldText: string,
    newText: string,
    options: ReplaceOptions = {}
  ): string | null {
    const lfContent = toLf(content);
    const lfOld = toLf(oldText);
    const count = countOccurrences(lfContent, lfOld);
    if (count === 0 || (count > 1 && !options.replaceAll)) return null;

    const replacement = withLineEnding(toLf(newText), detectLineEnding(content));
    const toOriginal = originalOffsets(content);
    let out = "";
    let kept = 0;
    for (let at = lfContent.indexOf(lfOld); at >= 0; at = lfContent.indexOf(lfOld, at)) {
      const start = toOriginal(at);
      at += lfOld.length;
      out += content.slice(kept, start) + replacement;
      kept = toOriginal(at);
    }
    return out + content.slice(kept);
  }
}

/**
 * Typographic punctuation a model retypes as its ASCII twin when it copies
 * text from memory. Every entry maps one UTF-16 unit to one, so an offset in
 * folded text is the same offset in the original.
 */
const PUNCTUATION_FOLD: ReadonlyMap<string, string> = new Map([
  ...[..."\u2018\u2019\u201A\u201B\u2032"].map((c) => [c, "'"] as const),
  ...[..."\u201C\u201D\u201E\u201F\u2033\u00AB\u00BB"].map((c) => [c, '"'] as const),
  ...[..."\u2010\u2011\u2012\u2013\u2014\u2212"].map((c) => [c, "-"] as const),
  ...[..."\u00A0\u2007\u2009\u202F"].map((c) => [c, " "] as const)
]);

const FOLDABLE_PUNCTUATION_RE = new RegExp(`[${[...PUNCTUATION_FOLD.keys()].join("")}]`, "g");

export function foldPunctuation(text: string): string {
  return text.replace(FOLDABLE_PUNCTUATION_RE, (c) => PUNCTUATION_FOLD.get(c) ?? c);
}

/** Length of the leading and trailing text two strings share, never overlapping. */
function sharedEdges(a: string, b: string): { prefix: number; suffix: number } {
  const max = Math.min(a.length, b.length);
  let prefix = 0;
  while (prefix < max && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < max - prefix && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++;
  return { prefix, suffix };
}

/**
 * Strategy 3: Match with typographic punctuation folded on both sides
 * (“ ” ‘ ’ – — NBSP vs " ' - space). The text the model kept unchanged at
 * the edges of its edit is written back as the file's own bytes, so a
 * retyped quote does not downgrade the file's typography; only what the
 * model actually changed comes from new_string.
 */
export class PunctuationFoldReplacer implements Replacer {
  name: ReplaceStrategy = "punctuation-fold";
  replace(content: string, oldText: string, newText: string): string | null {
    const foldedContent = foldPunctuation(content);
    const foldedOld = foldPunctuation(oldText);
    if (foldedContent === content && foldedOld === oldText) return null;
    if (countOccurrences(foldedContent, foldedOld) !== 1) return null;

    const start = foldedContent.indexOf(foldedOld);
    const end = start + oldText.length;
    const { prefix, suffix } = sharedEdges(oldText, newText);
    const changed = newText.slice(prefix, newText.length - suffix);
    return content.slice(0, start + prefix) + changed + content.slice(end - suffix);
  }
}

/**
 * Strategy 4: Match lines ignoring leading/trailing whitespace; preserve the
 * file's original indent on each replaced line (Aider's most valuable local-model fix).
 */
export class LineTrimReplacer implements Replacer {
  name: ReplaceStrategy = "line-trim";
  replace(content: string, oldText: string, newText: string): string | null {
    const oldLines = splitLinesKeepLast(oldText);
    const newLines = splitLinesKeepLast(newText);
    const matches = findLineTrimWindows(content, oldText);
    if (matches.length !== 1) return null;

    const contentLines = splitLinesKeepLast(content);
    const start = matches[0]!;
    const fileIndents = oldLines.map((_, j) => leadingWs(contentLines[start + j] ?? ""));

    // Map each new line by its indent relative to the block's first line: a
    // relative depth the needle also used takes the file's indent for that
    // depth; a new, deeper level is the file's first-line indent plus the
    // model's extra whitespace. (Adding the extra on top of a per-line file
    // indent double-indented nested lines — fatal in Python/YAML.)
    const oldBase = leadingWs(oldLines[0] ?? "").length;
    const fileIndentByRelDepth = new Map<number, string>();
    oldLines.forEach((line, j) => {
      if (line.trim() === "") return;
      const rel = leadingWs(line).length - oldBase;
      if (!fileIndentByRelDepth.has(rel)) fileIndentByRelDepth.set(rel, fileIndents[j] ?? "");
    });
    const fileFirst = fileIndents[0] ?? "";
    const newBase = leadingWs(newLines[0] ?? "");
    const rebuilt = newLines.map((line) => {
      if (line.trim() === "") return "";
      const rel = leadingWs(line).length - newBase.length;
      const mapped = fileIndentByRelDepth.get(rel);
      const indent =
        mapped ?? (rel > 0 ? fileFirst + leadingWs(line).slice(newBase.length) : fileFirst);
      return indent + line.trimStart();
    });

    const out = [...contentLines];
    out.splice(start, oldLines.length, ...rebuilt);
    return out.join("\n");
  }
}

/**
 * Strategy 5: Try padding/stripping a common leading-indent delta so SEARCH
 * blocks that omit outer indents still match (GPT/local-model classic failure).
 */
export class IndentFlexReplacer implements Replacer {
  name: ReplaceStrategy = "indent-flex";
  replace(content: string, oldText: string, newText: string): string | null {
    const oldLines = splitLinesKeepLast(oldText);
    // Multi-line only — single-line trimmed needles belong to unique-fragment.
    if (oldLines.length < 2) return null;

    const nonEmpty = oldLines.filter((l) => l.trim().length > 0);
    if (nonEmpty.length === 0) return null;

    const minIndent = Math.min(...nonEmpty.map((l) => leadingWs(l).length));
    const strippedOld = oldLines
      .map((l) => (l.trim() === "" ? "" : l.slice(Math.min(minIndent, leadingWs(l).length))))
      .join("\n");
    const strippedNew = splitLinesKeepLast(newText)
      .map((l) => (l.trim() === "" ? "" : l.slice(Math.min(minIndent, leadingWs(l).length))))
      .join("\n");

    // Probe common indent widths used in the wild (spaces + one tab unit).
    const probes = [0, 1, 2, 4, 6, 8, 10, 12, 16, 20, 24];
    const hits: Array<{ padded: string; pad: string }> = [];

    for (const n of probes) {
      const pad = " ".repeat(n);
      const paddedOld = strippedOld
        .split("\n")
        .map((l) => (l === "" ? "" : pad + l))
        .join("\n");
      const count = countOccurrences(content, paddedOld);
      if (count === 1) hits.push({ padded: paddedOld, pad });
      if (hits.length > 1) return null;
    }
    // Also try a single leading tab.
    const tabOld = strippedOld
      .split("\n")
      .map((l) => (l === "" ? "" : "\t" + l))
      .join("\n");
    if (countOccurrences(content, tabOld) === 1) {
      hits.push({ padded: tabOld, pad: "\t" });
    }
    if (hits.length !== 1) return null;

    const { padded, pad } = hits[0]!;
    const paddedNew = strippedNew
      .split("\n")
      .map((l) => (l === "" ? "" : pad + l))
      .join("\n");
    return replaceLiteral(content, padded, paddedNew);
  }
}

/**
 * Strategy 6: Unique fragment — when the model invents a continuation-line
 * indent (dense CSS/minified lines), trim the needle and replace the unique
 * occurrence inside a longer line. Refuses if the trimmed needle is too short
 * or matches more than once.
 */
export class UniqueFragmentReplacer implements Replacer {
  name: ReplaceStrategy = "unique-fragment";
  private static readonly MIN_NEEDLE = 12;

  replace(content: string, oldText: string, newText: string): string | null {
    const needle = oldText.trim();
    if (needle.length < UniqueFragmentReplacer.MIN_NEEDLE) return null;
    if (needle === oldText && content.includes(oldText)) return null; // simple would have won

    const n = countOccurrences(content, needle);
    if (n !== 1) return null;

    return replaceLiteral(content, needle, trimSharedEdges(oldText, newText));
  }
}

/**
 * `newText` without the edge whitespace it repeats from `oldText`, so a
 * mid-line replacement stays mid-line. Nothing else is ever cut.
 */
function trimSharedEdges(oldText: string, newText: string): string {
  const lead = oldText.slice(0, oldText.length - oldText.trimStart().length);
  const trail = oldText.slice(oldText.trimEnd().length);
  let start = 0;
  while (start < lead.length && newText[start] === lead[start]) start++;
  let end = newText.length;
  let cut = 0;
  while (cut < trail.length && end > start && newText[end - 1] === trail[trail.length - 1 - cut]) {
    end--;
    cut++;
  }
  return newText.slice(start, end);
}

/**
 * Lines a block-anchor window may span beyond the needle. Every extra line is
 * file content the model never quoted and the replacement deletes — a wide
 * window duplicates a block such as a CSS media query. Small slack still absorbs
 * a forgotten blank/comment line.
 */
export const BLOCK_ANCHOR_MAX_EXTRA_LINES = 2;

/** Strategy 7: Block-based first/last-line anchors (≥3 lines) with middle confirm. */
export class BlockAnchorReplacer implements Replacer {
  name: ReplaceStrategy = "block-anchor";
  replace(content: string, oldText: string, newText: string): string | null {
    const lines = oldText.split("\n");
    if (lines.length < 3) return null;

    const firstLine = lines[0]!.trim();
    const lastLine = lines[lines.length - 1]!.trim();
    if (!firstLine || !lastLine) return null;

    // Require at least one interior line so first/last braces alone cannot
    // silently delete a wrong middle span.
    const middleNeedles = lines
      .slice(1, -1)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (middleNeedles.length === 0) return null;

    const contentLines = content.split("\n");
    const windows: Array<{ start: number; end: number }> = [];

    for (let i = 0; i < contentLines.length; i++) {
      if (contentLines[i]?.trim() !== firstLine) continue;
      const lastAllowed = Math.min(
        i + lines.length + BLOCK_ANCHOR_MAX_EXTRA_LINES,
        contentLines.length
      );
      for (let j = i + 1; j < lastAllowed; j++) {
        if (contentLines[j]?.trim() !== lastLine) continue;
        const span = contentLines.slice(i, j + 1).map((l) => l.trim());
        const middleOk = middleNeedles.every((needle) => span.some((line) => line === needle));
        if (!middleOk) continue;
        windows.push({ start: i, end: j });
        break;
      }
      if (windows.length > 1) return null;
    }

    if (windows.length !== 1) return null;
    const { start, end } = windows[0]!;
    const newLines = [...contentLines];
    const replacementLines = newText.split("\n");
    newLines.splice(start, end - start + 1, ...replacementLines);
    return newLines.join("\n");
  }
}

/** Default cascade — safest → more tolerant. No semantic fuzzy. */
export const DEFAULT_REPLACE_CASCADE: Replacer[] = [
  new SimpleReplacer(),
  new EolReplacer(),
  new PunctuationFoldReplacer(),
  new LineTrimReplacer(),
  new IndentFlexReplacer(),
  new UniqueFragmentReplacer(),
  new BlockAnchorReplacer()
];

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
