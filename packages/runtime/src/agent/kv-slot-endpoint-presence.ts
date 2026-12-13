/**
 * Open submits on a self-hosted model server, visible to every Mokun runtime
 * on this machine. Each project runs its own runtime process, while a local
 * server usually has one KV slot: a process that sees only its own submits
 * would start title and memory forks into another project's running turn,
 * which then queues behind them and loses its warm prefix.
 *
 * One marker file per (process, session) in `~/.mokun/run/endpoint-busy/<server>/`
 * while the submit runs. A marker of a process that no longer exists is stale
 * and removed on read. Hosted endpoints serve many requests at once and keep
 * no markers.
 */

import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { getRuntimeRunDir } from "@mokun/core";

import { isSelfHostedProviderUrl, providerServerRoot } from "../provider/provider-url-utils.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

let presenceRoot: string | null = null;
const ownMarkers = new Set<string>();
let exitHookInstalled = false;

function rootDir(): string {
  return presenceRoot ?? path.join(getRuntimeRunDir(os.homedir()), "endpoint-busy");
}

function endpointDir(baseUrl: string): string {
  const key = createHash("sha256").update(providerServerRoot(baseUrl)).digest("hex").slice(0, 16);
  return path.join(rootDir(), key);
}

function markerName(sessionId: string): string {
  return `${process.pid}-${sessionId.replace(/[^A-Za-z0-9-]/g, "_")}`;
}

function pidOf(marker: string): number | null {
  const pid = Number(marker.slice(0, marker.indexOf("-")));
  return Number.isInteger(pid) && pid > 0 ? pid : null;
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: the process exists under another user.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function installExitHook(): void {
  if (exitHookInstalled) return;
  exitHookInstalled = true;
  process.once("exit", () => {
    for (const marker of ownMarkers) rmSync(marker, { force: true });
  });
}

/** Whether markers apply: a server on this machine or network, where the slot is shared. */
export function tracksEndpointPresence(baseUrl: string): boolean {
  return isSelfHostedProviderUrl(baseUrl);
}

/** A submit of `sessionId` started on `baseUrl`. */
export function openEndpointSubmit(baseUrl: string, sessionId: string): void {
  if (!tracksEndpointPresence(baseUrl)) return;
  try {
    const dir = endpointDir(baseUrl);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const marker = path.join(dir, markerName(sessionId));
    writeFileSync(marker, `${process.pid}\n`, { mode: 0o600 });
    ownMarkers.add(marker);
    installExitHook();
  } catch (error) {
    noteSuppressedError("kv-slot-endpoint-presence.open", error, "best-effort");
  }
}

/** The submit of `sessionId` on `baseUrl` ended. */
export function closeEndpointSubmit(baseUrl: string, sessionId: string): void {
  if (!tracksEndpointPresence(baseUrl)) return;
  const marker = path.join(endpointDir(baseUrl), markerName(sessionId));
  ownMarkers.delete(marker);
  try {
    rmSync(marker, { force: true });
  } catch (error) {
    noteSuppressedError("kv-slot-endpoint-presence.close", error, "best-effort");
  }
}

/** Another Mokun process has an open submit on `baseUrl`; stale markers are removed. */
export function endpointBusyInOtherProcess(baseUrl: string): boolean {
  if (!tracksEndpointPresence(baseUrl)) return false;
  const dir = endpointDir(baseUrl);
  let markers: string[];
  try {
    markers = readdirSync(dir);
  } catch (error) {
    noteSuppressedError("kv-slot-endpoint-presence.read", error, "probe");
    return false;
  }
  let busy = false;
  for (const marker of markers) {
    const pid = pidOf(marker);
    if (pid === null || pid === process.pid) continue;
    if (processAlive(pid)) busy = true;
    else rmSync(path.join(dir, marker), { force: true });
  }
  return busy;
}

/** Test hook: markers under `dir` instead of `~/.mokun/run`; `null` restores the default. */
export function setEndpointPresenceRootForTests(dir: string | null): void {
  presenceRoot = dir;
  ownMarkers.clear();
}
