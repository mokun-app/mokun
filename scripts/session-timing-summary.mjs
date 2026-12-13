/**
 * Summarizes `[session-timing]` marks from a runtime or Swift log.
 *
 * Both halves of the IPC boundary log `[session-timing] <op> <ms>ms` (text
 * lines, stamped or bare, or JSONL records of the runtime log) under
 * MOKUN_SESSION_TIMING=1 (runtime util `utils/session-timing.ts`, Swift
 * `SessionTiming`), and the gui-server logs `boot_ms=` once on ready. This
 * reads one captured log (file argument or stdin) and prints per-op count /
 * min / p50 / p95 / max / total, plus every boot_ms, so a session load/switch
 * trace reads as a distribution instead of a wall of lines.
 *
 *   tail -f ~/Library/Application\ Support/mokun/logs/runtime.log \
 *     | node scripts/session-timing-summary.mjs
 */

import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

// A JSONL line (`MOKUN_LOG_FORMAT=jsonl`) carries the same text as tag + msg.
function textOfLine(raw) {
  if (!raw.startsWith("{")) return raw;
  try {
    const record = JSON.parse(raw);
    if (typeof record?.msg !== "string") return raw;
    return record.tag ? `[${record.tag}] ${record.msg}` : record.msg;
  } catch {
    return raw;
  }
}

// The mark sits at the end of a `log stream` line (timestamp + process prefix)
// as well as bare in runtime.log, so match it anywhere in the line.
const TIMING_LINE = /\[session-timing\] (\S+) (\d+)ms\b/;
const BOOT_LINE = /\[gui-server\] ready\b.*\bboot_ms=(\d+)/;

/** Parses captured log text into timing marks and boot times. Pure. */
export function parseTimingLines(text) {
  const entries = [];
  const bootMs = [];
  for (const line of String(text).split(/\r?\n/)) {
    const raw = textOfLine(line);
    const timing = TIMING_LINE.exec(raw);
    if (timing) {
      entries.push({ op: timing[1], ms: Number(timing[2]) });
      continue;
    }
    const boot = BOOT_LINE.exec(raw);
    if (boot) bootMs.push(Number(boot[1]));
  }
  return { entries, bootMs };
}

/** Nearest-rank percentile of an ascending-sorted array. Pure. */
function percentile(sorted, fraction) {
  if (sorted.length === 0) return 0;
  const rank = Math.ceil(fraction * sorted.length);
  return sorted[Math.min(Math.max(rank, 1), sorted.length) - 1];
}

/**
 * Groups marks by op into a distribution, heaviest total first. Pure.
 * Each row: `{ op, count, min, p50, p95, max, total }` in ms.
 */
export function summarize(entries) {
  const byOp = new Map();
  for (const { op, ms } of entries) {
    const values = byOp.get(op);
    if (values) values.push(ms);
    else byOp.set(op, [ms]);
  }
  const rows = [];
  for (const [op, values] of byOp) {
    values.sort((a, b) => a - b);
    const total = values.reduce((sum, value) => sum + value, 0);
    rows.push({
      op,
      count: values.length,
      min: values[0],
      p50: percentile(values, 0.5),
      p95: percentile(values, 0.95),
      max: values[values.length - 1],
      total
    });
  }
  return rows.sort((a, b) => b.total - a.total || a.op.localeCompare(b.op));
}

function pad(value, width) {
  return String(value).padStart(width);
}

/** Renders `summarize` output and boot times as a fixed-width table. Pure. */
export function formatSummary(rows, bootMs) {
  const lines = [];
  if (bootMs.length > 0) {
    lines.push(`boot_ms: ${bootMs.join(", ")}`);
  }
  if (rows.length === 0) {
    lines.push("no [session-timing] marks found (set MOKUN_SESSION_TIMING=1 and rerun)");
    return lines.join("\n");
  }
  const headers = ["op", "count", "min", "p50", "p95", "max", "total"];
  const widths = [Math.max(...rows.map((r) => r.op.length), 3), 5, 5, 5, 5, 5, 6];
  const formatRow = (cells) =>
    [String(cells[0]).padEnd(widths[0])]
      .concat(cells.slice(1).map((cell, index) => pad(cell, widths[index + 1])))
      .join("  ");
  lines.push(formatRow(headers));
  for (const row of rows) {
    lines.push(formatRow([row.op, row.count, row.min, row.p50, row.p95, row.max, row.total]));
  }
  return lines.join("\n");
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function main() {
  const file = process.argv[2];
  const text = file ? await readFile(file, "utf8") : await readStdin();
  const { entries, bootMs } = parseTimingLines(text);
  process.stdout.write(formatSummary(summarize(entries), bootMs) + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
