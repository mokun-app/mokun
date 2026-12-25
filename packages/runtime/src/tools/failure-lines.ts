const FAILURE_LINE_RE =
  /\b(?:error|errors|fail|failed|failing|failure|panicked|assert(?:ion)?(?:error)?|exception|traceback)\b|[✗×✘]|\bE\d{3,5}\b|\bTS\d{4}\b/i;
/** Lines that only count or time the run — never identify a failure. */
const SUMMARY_LINE_RE =
  /^(?:tests?|test files|suites?|duration|time|ran|passed|failed)\b[^a-z]*(?:\b(?:passed|failed|skipped|total|todo)\b[^a-z]*)*$/i;

/** Whether a line of check output reports a failure rather than counting or timing the run. */
export function isFailureLine(line: string): boolean {
  return FAILURE_LINE_RE.test(line) && !SUMMARY_LINE_RE.test(line);
}

/** A failure line with positions, durations, counts and absolute roots removed. */
export function normalizeFailureLine(line: string, roots: readonly string[]): string | null {
  let text = line.trim();
  if (!text || !FAILURE_LINE_RE.test(text) || SUMMARY_LINE_RE.test(text)) return null;
  for (const root of roots) {
    if (root) text = text.split(root).join("<root>");
  }
  return text
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/\(\d+,\d+\)/g, "(#)")
    .replace(/(?<![A-Za-z0-9])\d+(?:\.\d+)?(?:\s?(?:ms|s|m))?\b/g, "#")
    .replace(/\s+/g, " ");
}

/** Failure lines grouped by normalized key, keeping the original lines (with positions). */
export function failureLinesByKey(text: string, roots: readonly string[]): Map<string, string[]> {
  const byKey = new Map<string, string[]>();
  for (const line of text.split(/\r?\n/)) {
    const key = normalizeFailureLine(line, roots);
    if (!key) continue;
    const lines = byKey.get(key) ?? [];
    lines.push(line.trim());
    byKey.set(key, lines);
  }
  return byKey;
}

/**
 * Failure lines in `post` beyond what `baseline` already had (multiset
 * difference on normalized lines), returned as the ORIGINAL lines so the model
 * still sees file:line positions.
 */
export function newFailureLines(
  post: string,
  baseline: string,
  roots: readonly string[]
): string[] {
  const before = failureLinesByKey(baseline, roots);
  const own: string[] = [];
  for (const [key, lines] of failureLinesByKey(post, roots)) {
    own.push(...lines.slice(before.get(key)?.length ?? 0));
  }
  return own;
}

/**
 * Whether a failing check's output adds nothing to the same check's output on
 * the pre-run tree. Failure lines decide when the output has any; an output
 * that names none (a JSON audit report) must match the baseline's whole text.
 */
export function sameFailureAsBaseline(
  post: string,
  baseline: string,
  roots: readonly string[]
): boolean {
  if (failureLinesByKey(post, roots).size > 0)
    return newFailureLines(post, baseline, roots).length === 0;
  const flat = (text: string): string =>
    roots
      .reduce((out, root) => (root ? out.split(root).join("<root>") : out), text)
      .replace(/\s+/g, " ")
      .trim();
  return flat(post) === flat(baseline);
}
