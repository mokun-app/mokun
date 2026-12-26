/**
 * Tool chrome models paste into edit arguments: `workspace_read` line numbers
 * (`12: `, `12| `), unified-diff `+`/`-` markers, and `Word§` hash anchors.
 * Each stripper applies only when EVERY line carries its chrome, so real
 * content (a Markdown `- item` list, `404: …` prose) is left alone.
 */

/** Matches `N: ` / `N:` prefixes from workspace_read display formatting. */
const READ_LINE_PREFIX_RE = /^\d+: ?/;
/** Matches `N| ` / `N|` from replace-failure previews (and some UIs). */
const READ_PIPE_PREFIX_RE = /^\d+\| ?/;
/** Suffix readers inject when a source line exceeds MAX_LINE_LENGTH. */
const READ_LINE_TRUNCATION_SUFFIX_RE = /\.\.\. \(line truncated to \d+ chars\)$/;
const UNIFIED_DIFF_HEADER_RE = /^(?:--- |\+\+\+ |@@ )/;

function looksLikeReadLineChrome(line: string): boolean {
  return READ_LINE_PREFIX_RE.test(line) || READ_PIPE_PREFIX_RE.test(line);
}

function stripOneReadLineChrome(line: string): string {
  return line
    .replace(READ_LINE_PREFIX_RE, "")
    .replace(READ_PIPE_PREFIX_RE, "")
    .replace(READ_LINE_TRUNCATION_SUFFIX_RE, "");
}

function readLineNumber(line: string): number | null {
  const m = line.match(/^(\d+)[:|]/);
  return m ? Number(m[1]) : null;
}

/**
 * Strip pasted workspace_read / failure-preview chrome from a replace needle.
 * Only when every non-empty line looks numbered AND the numbers ascend by one
 * (read output is consecutive) — avoids eating real `404: …` prose or YAML
 * maps with numeric keys.
 */
export function stripReadLinePrefixes(text: string): string {
  const lines = text.split("\n");
  const nonEmpty = lines.filter((l) => l.length > 0);
  if (nonEmpty.length === 0) return text;
  if (!nonEmpty.every((l) => looksLikeReadLineChrome(l))) return text;
  const numbers = nonEmpty.map(readLineNumber);
  for (let i = 1; i < numbers.length; i++) {
    const prev = numbers[i - 1];
    const cur = numbers[i];
    if (prev === null || prev === undefined || cur === null || cur === undefined || cur <= prev) {
      return text;
    }
  }
  return lines.map((l) => (l.length === 0 ? l : stripOneReadLineChrome(l))).join("\n");
}

/**
 * Read-line chrome on `new_string`, paired with a needle that needed it. The
 * needle already proved the model pasted read output, so the replacement only
 * has to carry the SAME chrome form on every non-empty line — its numbers need
 * not ascend (a model numbers every new line like the one it replaces).
 */
function stripPairedReadLinePrefixes(text: string): string {
  const lines = text.split("\n");
  const nonEmpty = lines.filter((l) => l.length > 0);
  if (nonEmpty.length === 0) return text;
  const sameForm =
    nonEmpty.every((l) => READ_LINE_PREFIX_RE.test(l)) ||
    nonEmpty.every((l) => READ_PIPE_PREFIX_RE.test(l));
  if (!sameForm) return text;
  return lines.map((l) => (l.length === 0 ? l : stripOneReadLineChrome(l))).join("\n");
}

/**
 * Strip pasted unified-diff chrome (`+`/`-` body lines, `---`/`+++`/`@@` headers).
 * Only when every content line is diff-marked — avoids eating real `+/-` CSS/math.
 */
export function stripUnifiedDiffPrefixes(text: string): string {
  const lines = text.split("\n");
  const contentLines = lines.filter((l) => {
    const trimmed = l.trim();
    return trimmed.length > 0 && !UNIFIED_DIFF_HEADER_RE.test(trimmed);
  });
  if (contentLines.length === 0) return text;
  if (!contentLines.every((l) => /^[+-]/.test(l))) return text;
  return lines
    .filter((l) => {
      const trimmed = l.trim();
      return trimmed.length === 0 || !UNIFIED_DIFF_HEADER_RE.test(trimmed);
    })
    .map((l) => (l.length === 0 ? l : l.replace(/^[+-]/, "")))
    .join("\n");
}

/** Matches `Word§` hash anchors from workspace_read(include_anchors=true). */
const HASH_ANCHOR_PREFIX_RE = /^[A-Z][a-zA-Z]*§/;

function stripHashAnchorPrefixes(text: string): string {
  const lines = text.split("\n");
  const stripped = lines.map((line) => {
    if (!HASH_ANCHOR_PREFIX_RE.test(line)) return line;
    const delim = line.indexOf("§");
    return delim >= 0 ? line.slice(delim + 1) : line;
  });
  return stripped.join("\n");
}

/** Normalize replace needles that were copied from tool chrome, not the file. */
export function stripReplaceEditChrome(text: string): string {
  return stripHashAnchorPrefixes(stripUnifiedDiffPrefixes(stripReadLinePrefixes(text)));
}

export type EditChromeClass = "read-line" | "unified-diff" | "hash-anchor";

/** Strip chrome and report which classes actually changed the text. */
export function stripEditChromeDetailed(text: string): {
  text: string;
  classes: ReadonlySet<EditChromeClass>;
} {
  const classes = new Set<EditChromeClass>();
  const afterRead = stripReadLinePrefixes(text);
  if (afterRead !== text) classes.add("read-line");
  const afterDiff = stripUnifiedDiffPrefixes(afterRead);
  if (afterDiff !== afterRead) classes.add("unified-diff");
  const afterHash = stripHashAnchorPrefixes(afterDiff);
  if (afterHash !== afterDiff) classes.add("hash-anchor");
  return { text: afterHash, classes };
}

/**
 * Apply to `new_string` only the chrome classes that `old_string` needed to
 * match. Each class still applies its own every-line rule, so plain content
 * (a Markdown `- item` list) is never rewritten unless it was pasted with the
 * same chrome as the needle.
 */
export function stripPairedEditChrome(text: string, classes: ReadonlySet<EditChromeClass>): string {
  let out = text;
  if (classes.has("read-line")) out = stripPairedReadLinePrefixes(out);
  if (classes.has("unified-diff")) out = stripUnifiedDiffPrefixes(out);
  if (classes.has("hash-anchor")) out = stripHashAnchorPrefixes(out);
  return out;
}

/**
 * The pair a replacement retries with when the needle carries tool chrome: the
 * needle stripped, the new text by the same classes. Undefined without chrome.
 */
export function stripPairedReplacement(
  oldText: string,
  newText: string
): { oldText: string; newText: string; classes: ReadonlySet<EditChromeClass> } | undefined {
  const stripped = stripEditChromeDetailed(oldText);
  if (stripped.classes.size === 0) return undefined;
  return {
    oldText: stripped.text,
    newText: stripPairedEditChrome(newText, stripped.classes),
    classes: stripped.classes
  };
}
