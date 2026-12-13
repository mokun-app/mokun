/**
 * Local dev servers this conversation started: the loopback ports its running
 * shell tasks' own process trees listen on, plus the origins those tasks
 * announced in their output (`Local: https://shop.test/`). Browser actions on
 * those pages need no dialog (`permission-ask-policy.ts`) — the user's own app
 * under test, like a preview. A printed URL counts only while a process of
 * that task's own tree listens on its port, and a server that prints nothing
 * (its output piped away) still counts by its listener; any other local
 * service (another app's dashboard on localhost) still asks, and so does
 * every remote page.
 */

import { getShellManager } from "../definitions/handlers/shell/shell-task-manager.js";
import { isLocalDevHost } from "./browser-pane-url.js";
import { isSandboxLoopbackPortProtected } from "../shell-sandbox/network-policy.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { listenersOfTree, type PortListener } from "./listening-port-owner.js";

/** Terminal styling (a dev server bolds its port) would split the URL. */
const ANSI_RE = /\u001b\[[0-9;?]*[A-Za-z]/g;
const LOCAL_URL_RE =
  /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:localhost|test))(?::\d{1,5})?/gi;
const LOOPBACK_ALIASES = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1"]);

/**
 * Comparable origin of a local URL — loopback aliases are one host (a server
 * bound to 0.0.0.0 answers on localhost). Null for anything not local.
 */
export function localOriginKey(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch (error) {
    noteSuppressedError("browser-pane-dev-origins.localOriginKey", error, "probe");
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!isLocalDevHost(host)) return null;
  const port = parsed.port || (parsed.protocol === "https:" ? "443" : "80");
  return `${parsed.protocol}//${LOOPBACK_ALIASES.has(host) ? "loopback" : host}:${port}`;
}

/** Mokun's own IPC and model-server ports are never a dev server, whatever a task prints. */
function isProtectedOrigin(key: string): boolean {
  return isSandboxLoopbackPortProtected(Number(key.slice(key.lastIndexOf(":") + 1)));
}

/** Local origins a command printed, deduplicated in order; Mokun's own ports excluded. */
export function extractLocalServerOrigins(output: string): string[] {
  const origins = new Set<string>();
  for (const match of output.replace(ANSI_RE, "").matchAll(LOCAL_URL_RE)) {
    const key = localOriginKey(match[0]);
    if (key && !isProtectedOrigin(key)) origins.add(key);
  }
  return [...origins];
}

/** True when `url` is a page of one of these dev-server origins. */
export function isDevServerUrl(url: string | undefined, origins: readonly string[]): boolean {
  if (!url || origins.length === 0) return false;
  const key = localOriginKey(url);
  return key !== null && origins.includes(key);
}

/** How long a listener verdict holds; a server that just started is re-probed soon. @provenance design */
const LISTENER_VERDICT_TTL_MS = 2_000;
const listenerVerdicts = new Map<string, { at: number; listeners: PortListener[] }>();

function listenersOfTask(taskId: string, pid: number): PortListener[] {
  const key = `${taskId}:${pid}`;
  const now = Date.now();
  const cached = listenerVerdicts.get(key);
  if (cached && now - cached.at < LISTENER_VERDICT_TTL_MS) return cached.listeners;
  const listeners = listenersOfTree(pid);
  listenerVerdicts.set(key, { at: now, listeners });
  if (listenerVerdicts.size > 256) listenerVerdicts.delete(listenerVerdicts.keys().next().value!);
  return listeners;
}

const portOf = (origin: string): number => Number(origin.slice(origin.lastIndexOf(":") + 1));

/** A socket a browser on this machine reaches through localhost: bound to loopback or every address. */
function servesLoopback(host: string): boolean {
  const bare = host.replace(/^\[|\]$/g, "");
  return bare === "*" || bare === "::" || isLocalDevHost(bare);
}

/** Origins of one task: what it announced and its tree listens on, then its silent loopback listeners. */
function originsOfTask(output: string, listeners: readonly PortListener[]): string[] {
  const listened = new Set(listeners.map((listener) => listener.port));
  const announced = extractLocalServerOrigins(output).filter((origin) =>
    listened.has(portOf(origin))
  );
  const covered = new Set(announced.map(portOf));
  const silent = listeners
    .filter((listener) => servesLoopback(listener.host) && !covered.has(listener.port))
    .map((listener) => `http://loopback:${listener.port}`)
    .filter((origin) => !isProtectedOrigin(origin));
  return [...new Set([...announced, ...silent])];
}

/** One listening port of a chat's running task. */
export interface DevServer {
  /** Comparable origin key (`localOriginKey`), what `isDevServerUrl` matches. */
  origin: string;
  /** Loopback origin to open, `http://localhost:5173`. */
  url: string;
  port: number;
  taskId: string;
  /** The command the task runs. */
  command: string;
  /** When the task started (ms since epoch). */
  startedAt: number;
}

/** The origin key back as a URL a browser opens: loopback aliases are `localhost`. */
function originUrlOf(key: string): string {
  return key.replace("//loopback:", "//localhost:");
}

/** Every loopback origin this conversation's running shell tasks' own process trees listen on. */
export function devServersOfSession(workspaceRoot: string, sessionId: string): DevServer[] {
  if (!sessionId) return [];
  const servers = new Map<string, DevServer>();
  for (const task of getShellManager(workspaceRoot).list(Number.MAX_SAFE_INTEGER)) {
    if (task.status !== "running" || task.owner?.sessionId !== sessionId) continue;
    for (const origin of originsOfTask(task.output, listenersOfTask(task.id, task.pid))) {
      if (servers.has(origin)) continue;
      servers.set(origin, {
        origin,
        url: originUrlOf(origin),
        port: portOf(origin),
        taskId: task.id,
        command: task.command,
        startedAt: task.startedAt
      });
    }
  }
  return [...servers.values()];
}

/** Origins this conversation's running shell tasks' own process trees listen on. */
export function devServerOriginsOfSession(workspaceRoot: string, sessionId: string): string[] {
  return devServersOfSession(workspaceRoot, sessionId).map((server) => server.origin);
}

/**
 * Origins this conversation's running shell tasks announced, without asking the
 * OS who listens (no probe): a link into one is the user's own app under test,
 * and a server that is not up yet shows its failure in the pane.
 */
export function announcedOriginsOfSession(workspaceRoot: string, sessionId: string): string[] {
  if (!sessionId) return [];
  const origins = new Set<string>();
  for (const task of getShellManager(workspaceRoot).list(Number.MAX_SAFE_INTEGER)) {
    if (task.status !== "running" || task.owner?.sessionId !== sessionId) continue;
    for (const origin of extractLocalServerOrigins(task.output)) origins.add(origin);
  }
  return [...origins];
}

/** The origin keys as URLs a browser opens (`http://localhost:5173`). */
export function openableOrigins(origins: readonly string[]): string[] {
  return origins.map(originUrlOf);
}
