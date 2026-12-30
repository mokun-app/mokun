/**
 * Text search for a person: every matching line of a folder with the matched
 * ranges, grouped by file. Same engine, ignore rules and credential exclusion
 * as the model's search (`ripgrep.ts`); that one shapes text for a prompt,
 * this one records for a list.
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { settleExecFailure } from "../platform/learned-exec.js";
import { resolveTool, toolExecEnv } from "../utils/bundled-tools.js";
import { trimTrailing } from "../utils/char-trim.js";
import { describeCut, startLearnedDeadline } from "../utils/learned-deadline.js";
import { graphemeCutIndex } from "../utils/text-segmentation.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { asRecordOrEmpty } from "../utils/unknown-record.js";
import {
  CREDENTIAL_CONTENT_GLOBS,
  RG_DEADLINES,
  rgIgnorePatterns,
  type RgIgnoreProfile
} from "./ripgrep.js";
import {
  completeLines,
  RG_MAX_BUFFER,
  rgFailureReason,
  type RgExecError
} from "./ripgrep-output.js";

const execAsync = promisify(execFile);
const RG = resolveTool("rg");

export interface TextMatchLine {
  /** 1-based line of the file. */
  line: number;
  /** The line without its indentation, cut around the first match when it is long. */
  text: string;
  /** Matched stretches of `text` as `[start, end)` in UTF-16 units. */
  ranges: Array<[number, number]>;
}

export interface TextMatchFile {
  /** Relative to the searched folder, with `/`. */
  path: string;
  matches: TextMatchLine[];
}

export interface TextMatches {
  files: TextMatchFile[];
  /** Matching lines in `files`. */
  matchCount: number;
  /** More lines match than are listed. */
  truncated: boolean;
  /** Why nothing could be searched. */
  error?: string;
}

/** Listed lines of one file; the rest of a file is one click away. @provenance cap */
const MAX_LINES_PER_FILE = 100;
/** Characters of a shown line. @provenance design */
const MAX_LINE_CHARS = 240;
/** Characters kept before the first match of a cut line. @provenance design */
const LEAD_CHARS = 40;

/** Cuts a line to what a list row can show and moves the ranges along. */
function shownLine(raw: string, ranges: Array<[number, number]>): Omit<TextMatchLine, "line"> {
  const line = trimTrailing(raw, "\r\n");
  const first = ranges[0]?.[0] ?? 0;
  const indent = Math.min(line.length - line.trimStart().length, first);
  const wanted =
    line.length - indent > MAX_LINE_CHARS ? Math.max(indent, first - LEAD_CHARS) : indent;
  const start = wanted === 0 ? 0 : graphemeCutIndex(line, wanted);
  const rest = line.slice(start);
  const kept = rest.slice(0, graphemeCutIndex(rest, MAX_LINE_CHARS));
  const lead = start > indent ? "…" : "";
  const moved = ranges
    .map(([from, to]): [number, number] => [
      Math.max(0, from - start) + lead.length,
      Math.min(kept.length, to - start) + lead.length
    ])
    .filter(([from, to]) => to > from);
  return { text: `${lead}${kept}${kept.length < rest.length ? "…" : ""}`, ranges: moved };
}

/** One `match` event of `rg --json`; null for every other event and for lines that are not text. */
function readMatch(eventLine: string): { path: string; match: TextMatchLine } | null {
  let event: Record<string, unknown>;
  try {
    event = asRecordOrEmpty(JSON.parse(eventLine));
  } catch (error) {
    noteSuppressedError("ripgrep-text-matches.event", error, "probe");
    return null;
  }
  if (event.type !== "match") return null;
  const data = asRecordOrEmpty(event.data);
  const file = asRecordOrEmpty(data.path).text;
  const text = asRecordOrEmpty(data.lines).text;
  if (typeof file !== "string" || typeof text !== "string") return null;
  if (typeof data.line_number !== "number" || !Array.isArray(data.submatches)) return null;
  // rg counts bytes, clients index UTF-16.
  const bytes = Buffer.from(text, "utf8");
  const unit = (offset: unknown) => bytes.subarray(0, Number(offset)).toString("utf8").length;
  const ranges = data.submatches.map((entry): [number, number] => {
    const { start, end } = asRecordOrEmpty(entry);
    return [unit(start), unit(end)];
  });
  return {
    path: file.replace(/^\.[\\/]/, "").replace(/\\/g, "/"),
    match: { line: data.line_number, ...shownLine(text, ranges) }
  };
}

function groupByFile(stdout: string, limit: number): TextMatches {
  const files = new Map<string, TextMatchLine[]>();
  let matchCount = 0;
  let truncated = false;
  for (const eventLine of stdout.split("\n")) {
    const found = eventLine ? readMatch(eventLine) : null;
    if (!found) continue;
    if (matchCount >= limit) {
      truncated = true;
      break;
    }
    matchCount += 1;
    const lines = files.get(found.path) ?? [];
    lines.push(found.match);
    files.set(found.path, lines);
    if (lines.length >= MAX_LINES_PER_FILE) truncated = true;
  }
  const collator = new Intl.Collator(undefined, { numeric: true });
  return {
    files: [...files]
      .map(([path, matches]) => ({ path, matches }))
      .sort((a, b) => collator.compare(a.path, b.path)),
    matchCount,
    truncated
  };
}

/** Lines under `root` that hold `query` literally; a query without capitals ignores case. */
export async function findTextMatches(
  root: string,
  query: string,
  options: { limit: number; ignoreProfile?: RgIgnoreProfile }
): Promise<TextMatches> {
  if (!query.trim()) return { files: [], matchCount: 0, truncated: false };
  const excluded = [...rgIgnorePatterns(options.ignoreProfile), ".mokun"];
  const args = [
    ...["--json", "--hidden", "-S", "-F", "--max-count", String(MAX_LINES_PER_FILE)],
    ...excluded.flatMap((pattern) => ["-g", `!${pattern}`]),
    ...CREDENTIAL_CONTENT_GLOBS.flatMap((pattern) => ["--iglob", `!${pattern}`]),
    ...["--", query, "."]
  ];
  const run = startLearnedDeadline(RG_DEADLINES.search);
  try {
    const { stdout } = await execAsync(RG, args, {
      cwd: root,
      timeout: run.deadline.ms,
      maxBuffer: RG_MAX_BUFFER,
      env: toolExecEnv()
    });
    run.settle("ok");
    return groupByFile(stdout, options.limit);
  } catch (error) {
    settleExecFailure(run, error);
    const failure = error as RgExecError;
    const reason = rgFailureReason(failure, describeCut(run.deadline));
    const partial = groupByFile(completeLines(failure.stdout ?? ""), options.limit);
    if (reason === null) return partial;
    // rg also exits with an error over one unreadable file: what it found still counts.
    return partial.matchCount > 0 ? { ...partial, truncated: true } : { ...partial, error: reason };
  }
}
