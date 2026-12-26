/**
 * What the pane's DevTools drawer shows: a tab's console and network log as
 * rows a person reads, from the collector the agent's `console` / `network`
 * reads use (`browser-pane-tab-logs.ts`). Read-only. A row carries what the
 * collector kept — never headers, cookies or bodies, which it does not store
 * — with every address and every address inside page text redacted again here,
 * so a row that left the collector unredacted still cannot reach a client.
 */

import {
  BROWSER_PANE_CONSOLE_CAP,
  BROWSER_PANE_NETWORK_CAP,
  type BrowserPaneDiagnostics
} from "./browser-pane-diagnostics.js";
import { redactBrowserPaneUrl } from "./browser-pane-url-redaction.js";
import {
  type BrowserPaneLogEntry,
  type BrowserPaneNetworkEntry
} from "./browser-pane-log-entries.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";

export type DevtoolsLevel = "error" | "warning" | "info" | "debug";

export interface DevtoolsConsoleRow {
  /** Stable number of the row within its tab; the handle `browserPanePick` `row` takes. */
  seq: number;
  kind: BrowserPaneLogEntry["kind"];
  level: DevtoolsLevel;
  text: string;
  at: number;
  url?: string;
  line?: number;
  frame?: string;
}

export interface DevtoolsNetworkRow {
  seq: number;
  method: string;
  url: string;
  at: number;
  type?: string;
  status?: number;
  ok?: boolean;
  mimeType?: string;
  durationMs?: number;
  failed?: string;
  frame?: string;
}

export interface DevtoolsConsoleCounts {
  error: number;
  warning: number;
  info: number;
  debug: number;
  total: number;
}

export interface DevtoolsNetworkCounts {
  total: number;
  /** A refused or failed request, or an answer with status 400 and above. */
  failed: number;
  /** No answer and no failure yet. */
  pending: number;
}

export interface DevtoolsSnapshot {
  tabId: string;
  /** `<tabId>.<revision>`: passing it back answers `unchanged` while nothing moved. */
  cursor: string;
  console: { rows: DevtoolsConsoleRow[]; counts: DevtoolsConsoleCounts; omitted: number };
  network: { rows: DevtoolsNetworkRow[]; counts: DevtoolsNetworkCounts; omitted: number };
}

/**
 * Rows of each list a read returns when the client names no `limit`.
 * @provenance design
 */
export const DEVTOOLS_ROWS_DEFAULT = 100;

const CONSOLE_LEVELS: Record<string, DevtoolsLevel> = {
  error: "error",
  assert: "error",
  warning: "warning",
  warn: "warning",
  log: "info",
  info: "info",
  verbose: "debug",
  debug: "debug",
  trace: "debug"
};

/** The drawer's level of a CDP console type or log level; an unknown one reads as `info`. */
export function devtoolsLevel(entry: BrowserPaneLogEntry): DevtoolsLevel {
  if (entry.kind === "exception") return "error";
  return CONSOLE_LEVELS[entry.level] ?? "info";
}

const URL_IN_TEXT_RE = /https?:\/\/[^\s<>"'`]+/gi;
const URL_TAIL_RE = /[)\].,;:!?]+$/;

/** `text` with the token values of every web address in it redacted. */
export function redactUrlsInText(text: string): string {
  return text.replace(URL_IN_TEXT_RE, (match) => {
    const tail = URL_TAIL_RE.exec(match)?.[0] ?? "";
    return `${redactBrowserPaneUrl(match.slice(0, match.length - tail.length))}${tail}`;
  });
}

/** A web address as the drawer shows it; undefined when it is no address that can be checked for tokens. */
export function redactedAddress(raw: string): string | undefined {
  if (!URL.canParse(raw)) return undefined;
  const redacted = redactBrowserPaneUrl(raw);
  return redactBrowserPaneUrl(redacted) === redacted ? redacted : undefined;
}

export function shapeConsoleRow(seq: number, entry: BrowserPaneLogEntry): DevtoolsConsoleRow {
  const url = entry.url ? redactedAddress(entry.url) : undefined;
  return {
    seq,
    kind: entry.kind,
    level: devtoolsLevel(entry),
    text: redactUrlsInText(entry.text),
    at: entry.at,
    ...(url ? { url } : {}),
    ...(entry.line !== undefined ? { line: entry.line } : {}),
    ...(entry.frame ? { frame: entry.frame } : {})
  };
}

/** Undefined when the request's address cannot be redacted: the row is withheld, not shown raw. */
export function shapeNetworkRow(
  seq: number,
  entry: BrowserPaneNetworkEntry
): DevtoolsNetworkRow | undefined {
  const url = redactedAddress(entry.url);
  if (!url) return undefined;
  return {
    seq,
    method: entry.method,
    url,
    at: entry.at,
    ...(entry.type ? { type: entry.type } : {}),
    ...(entry.status !== undefined ? { status: entry.status } : {}),
    ...(entry.ok !== undefined ? { ok: entry.ok } : {}),
    ...(entry.mimeType ? { mimeType: entry.mimeType } : {}),
    ...(entry.durationMs !== undefined ? { durationMs: entry.durationMs } : {}),
    ...(entry.failed ? { failed: redactUrlsInText(entry.failed) } : {}),
    ...(entry.frame ? { frame: entry.frame } : {})
  };
}

export function consoleCounts(entries: readonly BrowserPaneLogEntry[]): DevtoolsConsoleCounts {
  const counts: DevtoolsConsoleCounts = { error: 0, warning: 0, info: 0, debug: 0, total: 0 };
  for (const entry of entries) {
    counts[devtoolsLevel(entry)] += 1;
    counts.total += 1;
  }
  return counts;
}

export function networkCounts(entries: readonly BrowserPaneNetworkEntry[]): DevtoolsNetworkCounts {
  const counts: DevtoolsNetworkCounts = { total: entries.length, failed: 0, pending: 0 };
  for (const entry of entries) {
    if (entry.failed || (entry.status !== undefined && entry.status >= 400)) counts.failed += 1;
    else if (entry.status === undefined) counts.pending += 1;
  }
  return counts;
}

/** How many rows a read returns: the client's `limit` within [1, ring size], else the default. */
export function devtoolsLimit(requested: unknown, ring: number): number {
  const asked =
    typeof requested === "number" && Number.isFinite(requested) && requested >= 1
      ? Math.floor(requested)
      : DEVTOOLS_ROWS_DEFAULT;
  return Math.min(asked, ring);
}

export function devtoolsCursor(tabId: string, logs: BrowserPaneDiagnostics): string {
  return `${tabId}.${logs.revision}`;
}

/** The newest `limit` rows of both lists with the counts of the whole ring. */
export function readDevtools(
  tab: { tabId: string; logs: BrowserPaneDiagnostics },
  limit: number | undefined
): DevtoolsSnapshot {
  const { tabId, logs } = tab;
  const consoleEntries = logs.console();
  const networkEntries = logs.networkLog();
  const consoleLimit = devtoolsLimit(limit, BROWSER_PANE_CONSOLE_CAP);
  const networkLimit = devtoolsLimit(limit, BROWSER_PANE_NETWORK_CAP);
  const consoleRows = consoleEntries
    .slice(-consoleLimit)
    .map((entry) => shapeConsoleRow(logs.rowNumber(entry), entry));
  const networkRows = networkEntries
    .slice(-networkLimit)
    .map((entry) => shapeNetworkRow(logs.rowNumber(entry), entry))
    .filter((row): row is DevtoolsNetworkRow => row !== undefined);
  return {
    tabId,
    cursor: devtoolsCursor(tabId, logs),
    console: {
      rows: consoleRows,
      counts: consoleCounts(consoleEntries),
      omitted: consoleEntries.length - consoleRows.length
    },
    network: {
      rows: networkRows,
      counts: networkCounts(networkEntries),
      omitted: networkEntries.length - networkRows.length
    }
  };
}

/** The entry numbered `seq` in the tab's rings, if it is still there. */
export function findLogRow(
  logs: BrowserPaneDiagnostics,
  list: "console" | "network",
  seq: number
):
  | { list: "console"; entry: BrowserPaneLogEntry }
  | { list: "network"; entry: BrowserPaneNetworkEntry }
  | undefined {
  if (list === "console") {
    const entry = logs.console().find((candidate) => logs.rowNumber(candidate) === seq);
    return entry && { list, entry };
  }
  const entry = logs.networkLog().find((candidate) => logs.rowNumber(candidate) === seq);
  return entry && { list, entry };
}

export interface DevtoolsRead {
  tabId?: string;
  cursor?: string;
  limit?: number;
}

export type DevtoolsAnswer =
  | { ok: true; unchanged: true; tabId: string; cursor: string }
  | ({ ok: true; unchanged?: false } & DevtoolsSnapshot)
  | { ok: false; error: string };

export const NO_SUCH_TAB = "No open tab has this id.";

/** The drawer's read: nothing but the cursor while the log has not moved since `input.cursor`. */
export function devtoolsAnswer(
  session: Pick<BrowserPanePageSession, "logsOf">,
  input: DevtoolsRead
): DevtoolsAnswer {
  const tab = session.logsOf(input.tabId);
  if (!tab) return { ok: false, error: NO_SUCH_TAB };
  const cursor = devtoolsCursor(tab.tabId, tab.logs);
  if (input.cursor === cursor) return { ok: true, unchanged: true, tabId: tab.tabId, cursor };
  return { ok: true, ...readDevtools(tab, input.limit) };
}
