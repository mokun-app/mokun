import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";

import {
  HEARTBEAT_STALE_MS,
  decideReap,
  getRunDir,
  lockfileName,
  safeUnlink,
  writeLeaseFile,
  type LockfileData,
  type RuntimeLeaseFacts,
  type RuntimeLifetime
} from "./lockfile.js";
import { readPidStartTime } from "../utils/process-identity.js";
import { processIsAlive } from "./process-liveness.js";

/** @provenance derived — a third of `HEARTBEAT_STALE_MS`: three missed beats make a lease stale. */
export const LEASE_HEARTBEAT_MS = HEARTBEAT_STALE_MS / 3;

/**
 * Refresh the lease heartbeat, atomically. Called on a 15s interval by the
 * running server so a live session keeps its "do not reap" marker current.
 * Best-effort: a missing/corrupt file just means the next {@link writeLockfile}
 * re-creates it.
 */
export function refreshLease(workspaceHash: string, mode?: string): void {
  rewriteOwnLease("lockfile.refreshLease", workspaceHash, mode, (data) => {
    data.heartbeatAt = Date.now();
  });
}

/** Publish (or clear, with `null`) the conversations' activity in this runtime's own lease. */
export function updateLeaseActivity(
  workspaceHash: string,
  mode: string,
  activity: Record<string, unknown> | null
): void {
  rewriteOwnLease("lockfile.updateLeaseActivity", workspaceHash, mode, (data) => {
    if (activity) data.companionActivity = activity;
    else delete data.companionActivity;
  });
}

/** Read the lease, let `edit` change it, write it back atomically; never touches another owner's. */
function rewriteOwnLease(
  site: string,
  workspaceHash: string,
  mode: string | undefined,
  edit: (data: LockfileData) => void
): void {
  const file = path.join(getRunDir(), lockfileName(workspaceHash, mode));
  let data: LockfileData;
  try {
    data = JSON.parse(readFileSync(file, "utf-8")) as LockfileData;
  } catch (error) {
    noteSuppressedError(site, error, "probe");
    return;
  }
  if (data.pid !== process.pid) return; // Not ours — don't clobber another owner.
  edit(data);
  try {
    writeLeaseFile(file, data);
  } catch (error) {
    noteSuppressedError(site, error);
    safeUnlink(`${file}.${process.pid}.tmp`);
  }
}

/** Publish that this process's runtime now belongs to its clients (or its starter). */
export function updateLeaseLifetime(
  workspaceHash: string,
  mode: string,
  lifetime: RuntimeLifetime
): void {
  rewriteOwnLease("lockfile.updateLeaseLifetime", workspaceHash, mode, (data) => {
    data.lifetime = lifetime;
  });
}

/**
 * The lease of (workspace, mode) as written, live or not: whoever asks decides with
 * `decideReap` and a health probe. Null when there is none or it cannot be read.
 */
export function readRuntimeLease(
  workspaceHash: string,
  mode: string,
  dir: string = getRunDir()
): Partial<LockfileData> | null {
  try {
    const file = path.join(dir, lockfileName(workspaceHash, mode));
    return JSON.parse(readFileSync(file, "utf-8")) as Partial<LockfileData>;
  } catch (error) {
    noteSuppressedError("lease.readRuntimeLease", error, "probe");
    return null;
  }
}

/**
 * Start the heartbeat timer for this process's lease. Returns a stop function
 * to clear it on shutdown. The interval is unref'd so it never keeps the
 * process alive on its own.
 */
export function startLeaseHeartbeat(workspaceHash: string, mode?: string): () => void {
  const timer = setInterval(() => refreshLease(workspaceHash, mode), LEASE_HEARTBEAT_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}

/** A live runtime a local client may talk to (`mokun mcp`): its lease, read-only. */
export interface LiveRuntimeLease extends Omit<RuntimeLeaseFacts, "parentPid"> {
  buildHash?: string;
  port: number;
  /** IPC token — for the `X-Mokun-Token` header only. */
  token: string;
  mode?: string;
  workspaceHash?: string;
}

/**
 * Every runtime whose lease says it is live (process alive, same start time,
 * fresh heartbeat) and carries a port + token. Companion leases are left out:
 * their IPC tier refuses session creation, and the Mac's own runtimes serve
 * the same chats. Never reaps or rewrites anything.
 */
export function listLiveRuntimeLeases(
  opts: { dir?: string; now?: number; isAlive?: (pid: number) => boolean } = {}
): LiveRuntimeLease[] {
  const dir = opts.dir ?? getRunDir();
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch (error) {
    noteSuppressedError("lease.listLiveRuntimeLeases", error, "probe");
    return []; // No run dir: no runtime ever started.
  }
  const leases: LiveRuntimeLease[] = [];
  for (const file of entries) {
    if (!file.endsWith(".json")) continue;
    const data = readLiveLease(path.join(dir, file), opts, "lockfile.listLiveRuntimeLeases-2");
    if (!data || data.mode === "companion") continue;
    if (typeof data.port !== "number" || data.port <= 0 || !data.authToken) continue;
    leases.push(discoveryRow(data.port, data.authToken, data));
  }
  return leases;
}

const DISCOVERY_FIELDS = [
  "mode",
  "workspaceHash",
  "buildHash",
  "instanceId",
  "lifetime",
  "protocolVersion",
  "sandboxFloor",
  "features"
] as const;

/** The fields of a lease a client may read, absent ones left out. */
function discoveryRow(port: number, token: string, data: Partial<LockfileData>): LiveRuntimeLease {
  const facts = DISCOVERY_FIELDS.filter((key) => data[key] !== undefined).map((key) => [
    key,
    data[key]
  ]);
  return { port, token, ...(Object.fromEntries(facts) as Partial<LiveRuntimeLease>) };
}

type LeaseProbe = {
  dir?: string;
  now?: number;
  selfPid?: number;
  isAlive?: (pid: number) => boolean;
};

/** The lease in `file` when its owner is live (alive, same start time, fresh heartbeat); else null. */
function readLiveLease(file: string, opts: LeaseProbe, site: string): Partial<LockfileData> | null {
  let data: Partial<LockfileData>;
  try {
    data = JSON.parse(readFileSync(file, "utf-8")) as Partial<LockfileData>;
  } catch (error) {
    noteSuppressedError(site, error, "probe"); // Missing, half-written or foreign file.
    return null;
  }
  const decision = decideReap(data, {
    now: opts.now ?? Date.now(),
    selfPid: opts.selfPid ?? process.pid,
    isAlive: opts.isAlive ?? processIsAlive,
    readStart: readPidStartTime
  });
  return decision === "yield-live" ? data : null;
}

/** The runtimes that open a listener for the phone: the chat runtime and each code runtime. */
export type PhoneListenerMode = "chat" | "code";

/** The phone listener of the live runtime that owns `projectId` (its workspace hash). */
export interface PhoneListenerLease {
  port: number;
  token: string;
  projectId: string;
}

/** The live listener of `mode` the phone runtime proxies `projectId` to; read-only, never sent to a phone. */
export function findPhoneListenerLease(
  projectId: string,
  mode: PhoneListenerMode,
  opts: LeaseProbe = {}
): PhoneListenerLease | null {
  const file = path.join(opts.dir ?? getRunDir(), lockfileName(projectId, mode));
  const data = readLiveLease(file, opts, "lockfile.findPhoneListenerLease");
  if (!data || data.mode !== mode || data.workspaceHash !== projectId) return null;
  if (typeof data.companionPort !== "number" || data.companionPort <= 0 || !data.companionToken) {
    return null;
  }
  return { port: data.companionPort, token: data.companionToken, projectId };
}

/** A live code runtime's published activity, as read from its lease (not yet validated). */
export interface CodeLeaseActivity {
  projectId: string;
  activity: unknown;
}

/**
 * The activity every live code runtime with a phone listener published. Read-only, like
 * `findPhoneListenerLease`; a stale, dead or listener-less lease contributes nothing.
 */
export function listCodeLeaseActivity(opts: LeaseProbe = {}): CodeLeaseActivity[] {
  const dir = opts.dir ?? getRunDir();
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch (error) {
    noteSuppressedError("lease.listCodeLeaseActivity", error, "probe");
    return [];
  }
  const rows: CodeLeaseActivity[] = [];
  for (const file of entries.filter((name) => name.endsWith("-code.json"))) {
    const data = readLiveLease(path.join(dir, file), opts, "lockfile.listCodeLeaseActivity-2");
    if (data?.mode !== "code" || !data.workspaceHash) continue;
    if (!data.companionPort || !data.companionActivity) continue;
    rows.push({ projectId: data.workspaceHash, activity: data.companionActivity });
  }
  return rows;
}
