/** The lines of a project's files that hold a text (`searchWorkspaceText`), grouped by file. */

import { isRecord } from "./is-record.js";

export interface TextMatchLine {
  line: number;
  /** The line without its indentation. */
  text: string;
  /** Matched characters of `text`. */
  positions: number[];
}

export interface TextMatchFile {
  path: string;
  matches: TextMatchLine[];
}

export interface WorkspaceTextMatches {
  files: TextMatchFile[];
  matchCount: number;
  /** More lines match than are listed. */
  truncated: boolean;
}

function positionsIn(ranges: unknown, indent: number): number[] {
  if (!Array.isArray(ranges)) return [];
  return ranges.flatMap((range) => {
    if (!Array.isArray(range)) return [];
    const [start, end] = range;
    if (typeof start !== "number" || typeof end !== "number") return [];
    return Array.from({ length: Math.max(0, end - start) }, (_, index) => start + index - indent);
  });
}

function readLine(raw: unknown): TextMatchLine[] {
  if (!isRecord(raw) || typeof raw.line !== "number" || typeof raw.text !== "string") return [];
  const text = raw.text.trimStart();
  return [
    { line: raw.line, text, positions: positionsIn(raw.ranges, raw.text.length - text.length) }
  ];
}

export function readTextMatches(result: Record<string, unknown>): WorkspaceTextMatches {
  const files = Array.isArray(result.files) ? result.files : [];
  return {
    files: files.flatMap((file) =>
      isRecord(file) && typeof file.path === "string" && Array.isArray(file.matches)
        ? [{ path: file.path, matches: file.matches.flatMap(readLine) }]
        : []
    ),
    matchCount: typeof result.matchCount === "number" ? result.matchCount : 0,
    truncated: result.truncated === true
  };
}
