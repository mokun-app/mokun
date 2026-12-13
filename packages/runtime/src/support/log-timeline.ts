/**
 * Reads the rotated runtime log files into one time-ordered window, so a
 * latency outlier can be lined up against everything else that happened then.
 */
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";

/** `runtime.log` (current) and `runtime.log.<n>` (higher n = older). */
const LOG_FILE = /^runtime\.log(?:\.(\d+))?$/;
const TEXT_STAMP =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2}))(?=\s|$)/;

export interface TimelineGroup {
  /** Epoch ms of the stamped line that opens the group. */
  ts: number;
  /** The stamped line followed by the unstamped lines attached to it. */
  lines: string[];
}

export interface LogTimeline {
  groups: TimelineGroup[];
  /** The files that were read, oldest first. */
  files: string[];
}

function epochOf(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/** Epoch ms of a log line's leading stamp (text ISO prefix or JSONL `ts`), or `null` when unstamped. */
export function parseLogLineTimestamp(line: string): number | null {
  const text = TEXT_STAMP.exec(line);
  if (text) return epochOf(text[1]);
  if (!line.startsWith("{")) return null;
  try {
    return epochOf((JSON.parse(line) as { ts?: unknown }).ts);
  } catch (error) {
    noteSuppressedError("log-timeline.parseLogLineTimestamp", error, "probe");
    return null;
  }
}

/**
 * Splits log text into groups: every stamped line opens one, unstamped lines
 * (child output, stack traces, legacy lines) stay with the line before them.
 * Lines before the first stamp take `fallbackTs`.
 */
export function groupLogLines(text: string, fallbackTs: number): TimelineGroup[] {
  const groups: TimelineGroup[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (line === "") continue;
    const ts = parseLogLineTimestamp(line);
    const open = groups.at(-1);
    if (ts !== null || !open) groups.push({ ts: ts ?? fallbackTs, lines: [line] });
    else open.lines.push(line);
  }
  return groups;
}

/** Stable merge by timestamp: equal stamps keep file order, then line order. */
export function mergeTimelineGroups(groups: TimelineGroup[]): TimelineGroup[] {
  return groups
    .map((group, index) => ({ group, index }))
    .sort((a, b) => a.group.ts - b.group.ts || a.index - b.index)
    .map((entry) => entry.group);
}

export function selectTimelineWindow(
  groups: TimelineGroup[],
  sinceMs: number,
  untilMs: number
): TimelineGroup[] {
  return groups.filter((group) => group.ts >= sinceMs && group.ts <= untilMs);
}

async function listLogFilesOldestFirst(logDir: string): Promise<string[]> {
  let names: string[];
  try {
    names = await readdir(logDir);
  } catch (error) {
    noteSuppressedError("log-timeline.listLogFiles", error, "probe");
    return [];
  }
  const rotation = (name: string): number => Number(LOG_FILE.exec(name)?.[1] ?? 0);
  return names.filter((name) => LOG_FILE.test(name)).sort((a, b) => rotation(b) - rotation(a));
}

/**
 * The runtime log between `sinceMs` and `now` (epoch ms), oldest to newest
 * across `runtime.log.N` … `runtime.log`. A missing directory is an empty timeline.
 */
export async function readLogTimeline(input: {
  logDir: string;
  sinceMs: number;
  now: number;
}): Promise<LogTimeline> {
  const files = await listLogFilesOldestFirst(input.logDir);
  const groups: TimelineGroup[] = [];
  for (const name of files) {
    const filePath = path.join(input.logDir, name);
    const [text, info] = await Promise.all([readFile(filePath, "utf8"), stat(filePath)]);
    groups.push(...groupLogLines(text, info.mtimeMs));
  }
  const windowed = selectTimelineWindow(groups, input.sinceMs, input.now);
  return { groups: mergeTimelineGroups(windowed), files };
}

export function renderTimeline(timeline: LogTimeline): string {
  const lines = timeline.groups.flatMap((group) => group.lines);
  return lines.length > 0 ? `${lines.join("\n")}\n` : "";
}
