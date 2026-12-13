/**
 * The DevTools drawer's data as the runtime answers it (`browserPaneDevtools`):
 * a tab's console and network rows plus the counts of the whole ring. Decoded
 * here so the drawer never reads a raw answer. Network rows are not
 * append-only (status and duration fill in later), so a newer answer replaces
 * the rows it had.
 */

import { isRecord } from "./is-record.js";

export type DevtoolsList = "console" | "network";
export type ConsoleLevel = "error" | "warning" | "info" | "debug";

export interface ConsoleRowView {
  seq: number;
  level: ConsoleLevel;
  text: string;
  at: number;
  url: string | null;
  line: number | null;
}

export interface NetworkRowView {
  seq: number;
  method: string;
  url: string;
  at: number;
  status: number | null;
  ok: boolean | null;
  durationMs: number | null;
  failed: string | null;
}

export interface ConsoleCounts {
  error: number;
  warning: number;
  info: number;
  debug: number;
  total: number;
}

export interface NetworkCounts {
  total: number;
  failed: number;
  pending: number;
}

export interface DevtoolsLogs {
  tabId: string;
  cursor: string;
  console: { rows: ConsoleRowView[]; counts: ConsoleCounts; omitted: number };
  network: { rows: NetworkRowView[]; counts: NetworkCounts; omitted: number };
}

export type BrowserDevtoolsAnswer =
  | { kind: "unchanged"; tabId: string; cursor: string }
  | { kind: "logs"; logs: DevtoolsLogs }
  | { kind: "failed"; reason: string };

const LEVELS: readonly string[] = ["error", "warning", "info", "debug"];

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

function optionalText(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function readConsoleRow(value: unknown): ConsoleRowView[] {
  if (!isRecord(value) || typeof value.seq !== "number" || typeof value.text !== "string") {
    return [];
  }
  const level = LEVELS.includes(String(value.level)) ? (value.level as ConsoleLevel) : "info";
  return [
    {
      seq: value.seq,
      level,
      text: value.text,
      at: count(value.at),
      url: optionalText(value.url),
      line: typeof value.line === "number" ? value.line : null
    }
  ];
}

function readNetworkRow(value: unknown): NetworkRowView[] {
  if (!isRecord(value) || typeof value.seq !== "number" || typeof value.url !== "string") {
    return [];
  }
  return [
    {
      seq: value.seq,
      method: typeof value.method === "string" ? value.method : "GET",
      url: value.url,
      at: count(value.at),
      status: typeof value.status === "number" ? value.status : null,
      ok: typeof value.ok === "boolean" ? value.ok : null,
      durationMs: typeof value.durationMs === "number" ? value.durationMs : null,
      failed: optionalText(value.failed)
    }
  ];
}

function rows<T>(value: unknown, read: (entry: unknown) => T[]): T[] {
  return isRecord(value) && Array.isArray(value.rows) ? value.rows.flatMap(read) : [];
}

function omitted(value: unknown): number {
  return isRecord(value) ? count(value.omitted) : 0;
}

function readCounts(value: unknown): Record<string, number> {
  const counts = isRecord(value) && isRecord(value.counts) ? value.counts : {};
  return Object.fromEntries(Object.entries(counts).map(([key, n]) => [key, count(n)]));
}

export function readBrowserDevtools(value: unknown, fallbackError: string): BrowserDevtoolsAnswer {
  if (!isRecord(value) || value.success !== true) {
    return {
      kind: "failed",
      reason: isRecord(value) && typeof value.error === "string" ? value.error : fallbackError
    };
  }
  if (typeof value.tabId !== "string" || typeof value.cursor !== "string") {
    return { kind: "failed", reason: fallbackError };
  }
  if (value.unchanged === true) {
    return { kind: "unchanged", tabId: value.tabId, cursor: value.cursor };
  }
  const c = readCounts(value.console);
  const n = readCounts(value.network);
  return {
    kind: "logs",
    logs: {
      tabId: value.tabId,
      cursor: value.cursor,
      console: {
        rows: rows(value.console, readConsoleRow),
        counts: {
          error: c.error ?? 0,
          warning: c.warning ?? 0,
          info: c.info ?? 0,
          debug: c.debug ?? 0,
          total: c.total ?? 0
        },
        omitted: omitted(value.console)
      },
      network: {
        rows: rows(value.network, readNetworkRow),
        counts: { total: n.total ?? 0, failed: n.failed ?? 0, pending: n.pending ?? 0 },
        omitted: omitted(value.network)
      }
    }
  };
}

export function networkRowFailed(row: NetworkRowView): boolean {
  return row.failed !== null || row.ok === false;
}

export interface DevtoolsRowRef {
  list: DevtoolsList;
  seq: number;
}

/** The newest console error, else the newest failed request; null when the log has neither. */
export function newestErrorRow(logs: DevtoolsLogs): DevtoolsRowRef | null {
  const errors = logs.console.rows.filter((row) => row.level === "error");
  const error = errors.reduce<ConsoleRowView | null>(
    (best, row) => (best === null || row.seq > best.seq ? row : best),
    null
  );
  if (error) return { list: "console", seq: error.seq };
  const failed = logs.network.rows
    .filter(networkRowFailed)
    .reduce<NetworkRowView | null>(
      (best, row) => (best === null || row.seq > best.seq ? row : best),
      null
    );
  return failed ? { list: "network", seq: failed.seq } : null;
}

function lastSegment(url: string): string {
  try {
    const path = new URL(url).pathname;
    return path.split("/").filter(Boolean).at(-1) ?? new URL(url).host;
  } catch {
    return url;
  }
}

/** "api.ts:42": where a console message came from; empty when it names no address. */
export function consoleSource(row: ConsoleRowView): string {
  if (!row.url) return "";
  const file = lastSegment(row.url);
  return row.line === null ? file : `${file}:${row.line}`;
}

/** "POST /api/session": the request line of a network row (no host: the pane shows its own). */
export function networkTarget(row: NetworkRowView): string {
  try {
    const url = new URL(row.url);
    return `${row.method} ${url.pathname}${url.search}`;
  } catch {
    return `${row.method} ${row.url}`;
  }
}
