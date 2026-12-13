/**
 * Render helper for runtime fuzzy matches (`searchWorkspaceFiles` returns the
 * matched character indices into the path). Splits a slice of the path into
 * plain / matched runs so views never re-implement the matcher.
 */

export interface HighlightRun {
  text: string;
  match: boolean;
}

/**
 * Runs for `text`, which starts at `offset` inside the matched string;
 * `positions` are indices into that whole string.
 */
export function highlightRuns(
  text: string,
  positions: readonly number[],
  offset = 0
): HighlightRun[] {
  const hits = new Set(positions);
  const runs: HighlightRun[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const match = hits.has(index + offset);
    const last = runs[runs.length - 1];
    const ch = text[index] ?? "";
    if (last && last.match === match) last.text += ch;
    else runs.push({ text: ch, match });
  }
  return runs;
}
