/**
 * The browser pane's start page as the runtime answers it (`browserPaneLaunchpad`,
 * `browserPaneStartScript`, `browserPaneRecentPages`): servers this chat's tasks
 * listen with, project scripts, recently visited pages. Decoded here so the
 * pane never reads a raw answer; the server badge of the address field is
 * derived from the same servers.
 */

import { readFavicon } from "./browser-favicon.js";
import { isRecord } from "./is-record.js";
import { formatLocale } from "./ui-locale.js";

export interface LaunchpadServerView {
  url: string;
  port: number;
  taskId: string;
  command: string;
  startedAt: number;
  scriptName?: string;
  /** The page's icon (`data:` image) when the runtime has one. */
  favicon?: string;
}

export interface LaunchpadScriptView {
  name: string;
  command: string;
  script: string;
  port?: number;
  taskId?: string;
}

export interface RecentPageView {
  url: string;
  title: string;
  at: number;
  favicon?: string;
}

export interface BrowserLaunchpadView {
  servers: LaunchpadServerView[];
  scripts: LaunchpadScriptView[];
  recent: RecentPageView[];
}

export type StartScriptAnswer =
  { ok: true; alreadyRunning: boolean } | { ok: false; reason: string };

export interface RecentPagesAnswer {
  persisted: boolean;
  pages: RecentPageView[];
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function port(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 65535
    ? value
    : undefined;
}

function readServer(entry: unknown): LaunchpadServerView[] {
  if (!isRecord(entry) || !text(entry.url)) return [];
  const listening = port(entry.port);
  if (listening === undefined) return [];
  const scriptName = text(entry.scriptName);
  const favicon = readFavicon(entry.favicon);
  return [
    {
      url: text(entry.url),
      port: listening,
      taskId: text(entry.taskId),
      command: text(entry.command),
      startedAt: typeof entry.startedAt === "number" ? entry.startedAt : 0,
      ...(scriptName ? { scriptName } : {}),
      ...(favicon ? { favicon } : {})
    }
  ];
}

function readScript(entry: unknown): LaunchpadScriptView[] {
  if (!isRecord(entry) || !text(entry.name)) return [];
  const declared = port(entry.port);
  const taskId = text(entry.taskId);
  return [
    {
      name: text(entry.name),
      command: text(entry.command),
      script: text(entry.script),
      ...(declared !== undefined ? { port: declared } : {}),
      ...(taskId ? { taskId } : {})
    }
  ];
}

function faviconOf(entry: Record<string, unknown>): { favicon?: string } {
  const favicon = readFavicon(entry.favicon);
  return favicon ? { favicon } : {};
}

function readPages(value: unknown): RecentPageView[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) =>
    isRecord(entry) && text(entry.url)
      ? [
          {
            url: text(entry.url),
            title: text(entry.title),
            at: typeof entry.at === "number" ? entry.at : 0,
            ...faviconOf(entry)
          }
        ]
      : []
  );
}

/** A `browserPaneLaunchpad` answer; null when the runtime refused it. */
export function readBrowserLaunchpad(value: unknown): BrowserLaunchpadView | null {
  if (!isRecord(value) || value.success !== true) return null;
  return {
    servers: Array.isArray(value.servers) ? value.servers.flatMap(readServer) : [],
    scripts: Array.isArray(value.scripts) ? value.scripts.flatMap(readScript) : [],
    recent: readPages(value.recent)
  };
}

/** A `browserPaneStartScript` answer. */
export function readStartScriptAnswer(value: unknown, fallbackReason: string): StartScriptAnswer {
  if (isRecord(value) && value.success === true) {
    return { ok: true, alreadyRunning: value.alreadyRunning === true };
  }
  const reason = isRecord(value) ? text(value.error) : "";
  return { ok: false, reason: reason || fallbackReason };
}

/** A `browserPaneRecentPages` answer; null when the runtime refused it. */
export function readRecentPages(value: unknown): RecentPagesAnswer | null {
  if (!isRecord(value) || value.success !== true) return null;
  return { persisted: value.persisted === true, pages: readPages(value.pages) };
}

export function launchpadIsEmpty(launchpad: BrowserLaunchpadView): boolean {
  return (
    launchpad.servers.length === 0 &&
    launchpad.scripts.length === 0 &&
    launchpad.recent.length === 0
  );
}

/** The script's server is up (or, with no port to wait for, the task is running). */
export function scriptIsServing(
  script: LaunchpadScriptView,
  servers: readonly LaunchpadServerView[]
): boolean {
  if (servers.some((server) => server.scriptName === script.name)) return true;
  if (script.port !== undefined) return servers.some((server) => server.port === script.port);
  return script.taskId !== undefined;
}

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]", "0.0.0.0"]);

function parsedUrl(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

function portOf(url: URL): string {
  if (url.port) return url.port;
  return url.protocol === "https:" ? "443" : url.protocol === "http:" ? "80" : "";
}

/**
 * `web :5173` for a page served by one of this chat's servers (the script's name
 * when it came from one, else the port); null for any other page. Loopback host
 * spellings count as one host.
 */
export function serverBadgeFor(
  pageUrl: string,
  servers: readonly LaunchpadServerView[]
): string | null {
  const page = parsedUrl(pageUrl);
  if (!page || servers.length === 0) return null;
  for (const server of servers) {
    const candidate = parsedUrl(server.url);
    if (!candidate || portOf(candidate) !== portOf(page)) continue;
    const sameHost =
      candidate.hostname === page.hostname ||
      (LOOPBACK_HOSTS.has(candidate.hostname) && LOOPBACK_HOSTS.has(page.hostname));
    if (!sameHost) continue;
    return server.scriptName ? `${server.scriptName} :${server.port}` : `:${server.port}`;
  }
  return null;
}

/** The part of an address after its origin (`/login?next=/`), shown beside the server badge. */
export function pathOfUrl(url: string): string {
  const parsed = parsedUrl(url);
  return parsed ? `${parsed.pathname}${parsed.search}${parsed.hash}` : url;
}

/** `localhost:3011/docs` for a row of recent pages and servers: the address without its scheme. */
export function displayAddress(url: string): string {
  const parsed = parsedUrl(url);
  if (!parsed || !/^https?:$/.test(parsed.protocol)) return url;
  const path = parsed.pathname === "/" ? "" : parsed.pathname;
  return `${parsed.host}${path}${parsed.search}`;
}

/** "2 minutes ago", "4 months ago" for a time that has passed, in the UI's formatting language. */
export function sinceText(at: number, now: number): string {
  const seconds = Math.round((at - now) / 1000);
  const format = new Intl.RelativeTimeFormat(formatLocale, { numeric: "auto" });
  const steps: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ["year", 31_557_600],
    ["month", 2_629_800],
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60]
  ];
  for (const [unit, size] of steps) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  }
  return format.format(Math.min(seconds, 0), "second");
}

/** The host of an address (`localhost:5173`), else the address itself. */
export function hostOfUrl(url: string): string {
  return parsedUrl(url)?.host || url;
}
