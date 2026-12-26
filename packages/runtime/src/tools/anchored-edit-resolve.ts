import { graphemeCutIndex } from "../utils/text-segmentation.js";
import { getDelimiter, splitAnchor } from "../utils/line-hashing.js";

export interface AnchorResolution {
  index: number;
  error?: string;
  /** Lossless/recovery reshape applied so the model can learn what worked. */
  normalization?: string;
}

function findUniqueLineIndex(lines: string[], content: string): number {
  if (!content) return -1;
  const exact: number[] = [];
  const trimmedRight: number[] = [];
  const trimmedBoth: number[] = [];
  const needleTrimEnd = content.trimEnd();
  const needleTrim = content.trim();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line === content) exact.push(i);
    else if (line.trimEnd() === needleTrimEnd) trimmedRight.push(i);
    else if (needleTrim && line.trim() === needleTrim) trimmedBoth.push(i);
  }
  if (exact.length === 1) return exact[0]!;
  if (exact.length === 0 && trimmedRight.length === 1) return trimmedRight[0]!;
  // Leading-whitespace-insensitive last resort. The caller trims the anchor
  // before it gets here, so without this an indented line can never be matched
  // by its bare content — which silently disabled the documented "bare unique
  // line" form for everything inside a function or block. Uniqueness is still
  // required, so this can never pick the wrong one of several candidates.
  if (exact.length === 0 && trimmedRight.length === 0 && trimmedBoth.length === 1) {
    return trimmedBoth[0]!;
  }
  return -1;
}

/** @provenance design */
const EXAMPLE_LINE_MAX_CHARS = 60;

/** A real `Tag§line` pair from this file, so the model sees what a complete anchor looks like. */
function anchorTagExample(lines: string[], tags: string[]): string {
  const i = lines.findIndex((line, at) => line.trim() !== "" && Boolean(tags[at]));
  if (i < 0) return `e.g. Tag${getDelimiter()}<the line>`;
  const line = lines[i]!.trim();
  const shown = line.slice(0, graphemeCutIndex(line, EXAMPLE_LINE_MAX_CHARS));
  return `e.g. ${tags[i]}${getDelimiter()}${shown}`;
}

function isDictionaryAnchorWord(word: string): boolean {
  return /^[A-Z][a-zA-Z]*$/.test(word);
}

/** A pasted block for one anchor names its outer line; null when the anchor is one line. */
function resolveMultiLineAnchor(
  type: "anchor" | "end_anchor",
  anchorRaw: string,
  normalizedLineHashes: string[],
  lines: string[]
): AnchorResolution | null {
  if (!/\r?\n/.test(anchorRaw)) return null;
  const rawLines = anchorRaw.split(/\r?\n/).filter((line) => line.trim() !== "");
  const edge = type === "anchor" ? rawLines[0] : rawLines[rawLines.length - 1];
  if (edge !== undefined && rawLines.length > 1) {
    const resolved = resolveAnchorTarget(type, edge, normalizedLineHashes, lines);
    if (resolved.index === -1) return resolved;
    return {
      index: resolved.index,
      normalization:
        `${type} held ${rawLines.length} lines; used its ${type === "anchor" ? "first" : "last"} line ` +
        `(line ${resolved.index + 1}) — an anchor names one line`
    };
  }
  return null;
}

/** An anchor that starts with a tag word: by the tag, its line text deciding where the two disagree. */
function resolveTaggedAnchor(
  type: "anchor" | "end_anchor",
  anchorName: string,
  providedContent: string | undefined,
  normalizedLineHashes: string[],
  lines: string[]
): AnchorResolution {
  const index = normalizedLineHashes.indexOf(anchorName);
  if (index !== -1) {
    if (!providedContent) return { index };
    if (providedContent.includes("\n") || providedContent.includes("\r")) {
      return {
        index: -1,
        error: `${type} "${anchorName}" must refer to a single line only.`
      };
    }
    const actual = lines[index]!;
    if (providedContent === actual || providedContent.trimEnd() === actual.trimEnd()) {
      return { index };
    }
    const byContent = findUniqueLineIndex(lines, providedContent);
    if (byContent !== -1) {
      if (byContent === index) return { index };
      return {
        index: byContent,
        normalization:
          `${type} word "${anchorName}" pointed at a different line than its content; ` +
          `resolved via unique line content (line ${byContent + 1})`
      };
    }
    return {
      index: -1,
      error:
        `${type} "${anchorName}" content mismatch at line ${index + 1}. ` +
        `Expected that line's text, or omit the text after ${getDelimiter()} and pass only "${anchorName}". ` +
        `Re-read with include_anchors=true if unsure.`
    };
  }

  if (providedContent) {
    const byContent = findUniqueLineIndex(lines, providedContent);
    if (byContent !== -1) {
      return {
        index: byContent,
        normalization:
          `${type} word "${anchorName}" was not in the file; resolved via unique line content ` +
          `(line ${byContent + 1})`
      };
    }
  }

  return {
    index: -1,
    error:
      `${type} "${anchorName}" not found${providedContent ? "" : ": the source line text is missing"}. ` +
      `${type} must include the line text — ${anchorTagExample(lines, normalizedLineHashes)} — ` +
      `or just the unique source line alone. "Word" in the prompt is a placeholder, not a tag. ` +
      `Re-read with include_anchors=true to see the real tags.`
  };
}

/**
 * Resolve an edit target for local models (L2 normalize-at-accept).
 *
 * Accepts, in order of preference:
 * 1. Canonical `Word§exact line` when Word exists and content matches (or is empty)
 * 2. `Word§…` with mismatched content → unique content match elsewhere (common mix-up)
 * 3. Valid Word missing from file → unique match on the content after the anchor
 * 4. Bare unique line content (no Word§) — common when models skip include_anchors
 * 5. Invalid `word§content` (e.g. lowercase invent) → unique match on the content after the anchor
 */
export function resolveAnchorTarget(
  type: "anchor" | "end_anchor",
  rawAnchor: string | undefined,
  normalizedLineHashes: string[],
  lines: string[]
): AnchorResolution {
  const anchorRaw = (rawAnchor || "").trim();
  if (!anchorRaw) {
    return { index: -1, error: `${type} is missing.` };
  }

  const multiLine = resolveMultiLineAnchor(type, anchorRaw, normalizedLineHashes, lines);
  if (multiLine) return multiLine;

  const hasDelimiter = anchorRaw.includes(getDelimiter());
  const { anchor: anchorName, content: providedContent } = splitAnchor(anchorRaw);
  const wordOk = isDictionaryAnchorWord(anchorName);

  if (wordOk) {
    return resolveTaggedAnchor(type, anchorName, providedContent, normalizedLineHashes, lines);
  }

  // Bare line / invented prefix — resolve by unique content.
  const candidates: string[] = [];
  if (hasDelimiter && providedContent) candidates.push(providedContent);
  candidates.push(anchorRaw);
  if (anchorName && anchorName !== anchorRaw) candidates.push(anchorName);

  for (const candidate of candidates) {
    const byContent = findUniqueLineIndex(lines, candidate);
    if (byContent !== -1) {
      return {
        index: byContent,
        normalization:
          `${type} resolved from unique line content (line ${byContent + 1}); ` +
          `Word${getDelimiter()} prefix not required when the line is unique`
      };
    }
  }

  return {
    index: -1,
    error:
      `${type} could not be resolved. Prefer a unique source line, or copy ` +
      `Word${getDelimiter()}line from workspace_read(include_anchors=true). ` +
      `For a trivial unique string swap you can also use workspace_replace.`
  };
}
