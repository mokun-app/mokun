/**
 * `mokun session export` — full-fidelity JSON of stored sessions for
 * analysis: the archive envelope, regenerated from the database. Optional
 * `--with-traces` copies the session's trace folder and events sidecar
 * beside the JSON.
 */
import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getGlobalConfigDirFromEnv } from "@mokun/core";
import {
  exportSessionJson,
  getSessionsDir,
  listSessions,
  readSession,
  resolveSessionEventsPath
} from "@mokun/runtime";

function tracesDirFor(sessionId: string): string {
  return path.join(getGlobalConfigDirFromEnv(), "traces", sessionId);
}

function exportOne(id: string, outDir: string, withTraces: boolean): string[] {
  const record = readSession(id);
  if (!record) {
    console.error(`session not found: ${id}`);
    return [];
  }
  const exported = exportSessionJson({
    id,
    ...(record.title ? { title: record.title } : {}),
    messages: record.messages.map((message) => ({ ...message })),
    record: { ...record }
  });
  const base = `${id}-${exported.filename}`;
  const jsonPath = path.join(outDir, base);
  writeFileSync(jsonPath, exported.content, "utf8");
  const written = [jsonPath];
  if (withTraces) {
    const traces = tracesDirFor(id);
    if (existsSync(traces)) {
      const dest = path.join(outDir, `${id}-traces`);
      cpSync(traces, dest, { recursive: true });
      written.push(dest);
    }
    const events = resolveSessionEventsPath(getSessionsDir(), id);
    if (existsSync(events)) {
      const dest = path.join(outDir, `${id}.events.jsonl`);
      cpSync(events, dest);
      written.push(dest);
    }
  }
  return written;
}

export interface SessionExportArgs {
  id: string | undefined;
  all: boolean;
  withTraces: boolean;
  outDir: string;
}

/** `[<id>] [--all] [--with-traces] [--out <dir>|--out=<dir>]` — a flag's value is never the id. */
export function parseSessionExportArgs(args: string[], cwd = process.cwd()): SessionExportArgs {
  let outDir = path.join(cwd, "mokun-session-export");
  let id: string | undefined;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg === "--out") outDir = path.resolve(cwd, args[++i] ?? outDir);
    else if (arg.startsWith("--out=")) outDir = path.resolve(cwd, arg.slice("--out=".length));
    else if (!arg.startsWith("--") && id === undefined) id = arg;
  }
  return { id, all: args.includes("--all"), withTraces: args.includes("--with-traces"), outDir };
}

export function runSessionExportCommand(args: string[]): number {
  const { id, all, withTraces, outDir } = parseSessionExportArgs(args);
  if (!all && !id) {
    console.error("Usage: mokun session export <sessionId|--all> [--out <dir>] [--with-traces]");
    return 2;
  }
  const ids = all ? listSessions().map((session) => session.id) : [id!];
  if (ids.length === 0) {
    console.error("no sessions to export");
    return 1;
  }
  mkdirSync(outDir, { recursive: true });
  let exported = 0;
  for (const sessionId of ids) {
    exported += exportOne(sessionId, outDir, withTraces).length > 0 ? 1 : 0;
  }
  console.log(`exported ${exported} session(s) to ${outDir}`);
  return exported > 0 ? 0 : 1;
}
