/**
 * Approval rate of the permission dialogs a user actually answered, per
 * guard that forced them, read from real session traces.
 *
 * A dialog that is allowed almost every time within seconds protects nothing
 * and teaches the user to click; a guard whose answered dialogs stay above the
 * rate below is a calibration bug, not safety. The forcing guard is the
 * `guard`-layer `ask` decision of the same call; a dialog without one is the
 * permission gate's own risk ask, keyed by tool. Answers faster than the
 * auto-resolve floor came from a standing rule or an eval driver, not a person.
 *
 *   node scripts/dialog-approval-summary.mjs [~/Library/Application\ Support/mokun/traces]
 */

import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** @provenance design — below this an answer is a standing rule or an eval driver. */
const AUTO_RESOLVE_FLOOR_MS = 500;
/** @provenance design — answered dialogs per guard before its rate is judged. */
const MIN_ANSWERED = 10;
/** @provenance design — allowed share above which a dialog no longer informs. */
const FATIGUE_RATE = 0.95;

function parseLines(text) {
  const events = [];
  for (const line of text.split("\n")) {
    if (!line.startsWith("{")) continue;
    try {
      events.push(JSON.parse(line));
    } catch {
      // A line cut off by a crash mid-write carries no decision.
    }
  }
  return events;
}

/** One answered dialog per call: who forced it, the answer, the wait. */
export function answeredDialogs(events, source = "") {
  const forcedBy = new Map();
  const asked = new Map();
  const answered = [];
  for (const event of events) {
    if (event?.type !== "policy_decision" || typeof event.callId !== "string") continue;
    if (event.layer === "guard" && event.decision === "ask" && event.guardId) {
      forcedBy.set(event.callId, event.guardId);
    } else if (event.layer === "permission" && event.decision === "await_authorization") {
      asked.set(event.callId, event);
    } else if (event.layer === "permission" && asked.has(event.callId)) {
      const ask = asked.get(event.callId);
      asked.delete(event.callId);
      answered.push({
        source,
        guard: forcedBy.get(event.callId) ?? `permission_gate:${ask.toolName ?? "?"}`,
        allowed: event.decision === "allow",
        waitMs: Date.parse(event.recordedAt) - Date.parse(ask.recordedAt)
      });
    }
  }
  return answered;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
}

/** Per-guard rows of the dialogs a person answered, most answered first. */
export function summarizeDialogs(dialogs) {
  const byGuard = new Map();
  for (const dialog of dialogs) {
    if (!(dialog.waitMs >= AUTO_RESOLVE_FLOOR_MS)) continue;
    const rows = byGuard.get(dialog.guard) ?? [];
    rows.push(dialog);
    byGuard.set(dialog.guard, rows);
  }
  return [...byGuard]
    .map(([guard, rows]) => {
      const allowed = rows.filter((row) => row.allowed).length;
      const rate = allowed / rows.length;
      return {
        guard,
        answered: rows.length,
        allowed,
        sessions: new Set(rows.map((row) => row.source)).size,
        medianWaitMs: median(rows.map((row) => row.waitMs)),
        fatigued: rows.length >= MIN_ANSWERED && rate > FATIGUE_RATE
      };
    })
    .sort((a, b) => b.answered - a.answered);
}

async function readTraceDir(root) {
  const dialogs = [];
  for (const session of await readdir(root, { withFileTypes: true })) {
    if (!session.isDirectory()) continue;
    const dir = path.join(root, session.name);
    for (const file of await readdir(dir)) {
      if (!file.endsWith(".jsonl")) continue;
      const events = parseLines(await readFile(path.join(dir, file), "utf8"));
      dialogs.push(...answeredDialogs(events, session.name));
    }
  }
  return dialogs;
}

async function main() {
  const root =
    process.argv[2] ?? path.join(homedir(), "Library", "Application Support", "mokun", "traces");
  const rows = summarizeDialogs(await readTraceDir(root));
  for (const row of rows) {
    const pct = ((row.allowed / row.answered) * 100).toFixed(1);
    const wait = (row.medianWaitMs / 1000).toFixed(1);
    const flag = row.fatigued ? "  <- allowed almost always: recalibrate" : "";
    console.log(
      `${row.guard.padEnd(48)} answered=${String(row.answered).padStart(4)} allowed=${pct}% ` +
        `sessions=${row.sessions} median=${wait}s${flag}`
    );
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main();
}
