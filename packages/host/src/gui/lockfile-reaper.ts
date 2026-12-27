import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError, unknownErrorMessage } from "@mokun/runtime";

import { PROTOCOL_VERSION } from "./build-info.js";
import {
  decideReap,
  getRunDir,
  readPidStartTime,
  safeUnlink,
  type LockfileData
} from "@mokun/runtime";
import { processIsAlive } from "@mokun/runtime";

/**
 * Deadline of the loopback health probe of an incumbent runtime: a healthy one answers from the
 * same machine, so this only decides when a wedged incumbent counts as dead.
 * @provenance design
 */
const INCUMBENT_HEALTH_TIMEOUT_MS = 2000;
/**
 * Pause between SIGTERM and SIGKILL of a reaped orphan: time to save state without holding boot.
 * @provenance design
 */
const REAP_ESCALATE_DELAY_MS = 400;
/**
 * How long the log of a runtime that is gone stays readable after its last line.
 * @provenance design
 */
const RUNTIME_LOG_KEEP_MS = 14 * 24 * 60 * 60_000;

export interface IncumbentHealthProbe {
  ok: boolean;
  buildHash?: string | null;
  protocolVersion?: number | null;
  /** A runtime's `/health` for a local caller: see `RuntimeIdentity.modelCredential`. */
  modelCredential?: string;
  compatible: boolean;
  /** Something answered on the port: whatever it said, the process there is serving. */
  answered?: boolean;
  reason?: string;
  /** No answer within the probe's window: the process may be busy, not gone. */
  timedOut?: boolean;
}

/**
 * Authenticated /health check against a live lease.
 * Incompatible protocols are surfaced — never silently killed.
 */
export async function probeIncumbentHealth(opts: {
  port: number;
  authToken: string;
  expectedProtocol?: number;
  fetchImpl?: typeof fetch;
}): Promise<IncumbentHealthProbe> {
  const expected = opts.expectedProtocol ?? PROTOCOL_VERSION;
  const fetchFn = opts.fetchImpl ?? fetch;
  try {
    const res = await fetchFn(`http://127.0.0.1:${opts.port}/health`, {
      headers: { "X-Mokun-Token": opts.authToken },
      signal: AbortSignal.timeout(INCUMBENT_HEALTH_TIMEOUT_MS)
    });
    if (!res.ok) {
      return { ok: false, compatible: false, answered: true, reason: `health HTTP ${res.status}` };
    }
    const body = (await res.json()) as {
      ok?: boolean;
      buildHash?: string | null;
      protocolVersion?: number | null;
      modelCredential?: string;
    };
    const protocolVersion = body.protocolVersion ?? null;
    if (typeof protocolVersion === "number" && protocolVersion !== expected) {
      return {
        ok: body.ok === true,
        answered: true,
        buildHash: body.buildHash ?? null,
        protocolVersion,
        compatible: false,
        reason: `protocol mismatch (expected ${expected}, got ${protocolVersion})`
      };
    }
    return {
      ok: body.ok === true,
      answered: true,
      buildHash: body.buildHash ?? null,
      protocolVersion,
      ...(body.modelCredential ? { modelCredential: body.modelCredential } : {}),
      compatible: true
    };
  } catch (error) {
    return {
      ok: false,
      compatible: false,
      reason: unknownErrorMessage(error),
      ...(error instanceof Error && error.name === "TimeoutError" ? { timedOut: true } : {})
    };
  }
}

/** Drops old runtime logs of every folder; one whose runtime still holds a lease stays. */
function sweepRuntimeLogs(dir: string, entries: readonly string[]): void {
  const leases = new Set(entries.filter((file) => file.endsWith(".json")));
  for (const file of entries) {
    const runtime = /^(.+)\.log(?:\.old)?$/.exec(file)?.[1];
    if (runtime === undefined || leases.has(`${runtime}.json`)) continue;
    const log = path.join(dir, file);
    try {
      if (Date.now() - statSync(log).mtimeMs > RUNTIME_LOG_KEEP_MS) safeUnlink(log);
    } catch (error) {
      noteSuppressedError("lockfile-reaper.sweepRuntimeLogs", error, "probe");
    }
  }
}

/**
 * Reap stale runtimes for a workspace across ALL modes. Kills the whole process
 * group (so MCP/python children die too) with SIGTERM, escalating to SIGKILL.
 */
export async function killStaleProcesses(workspaceHash: string): Promise<void> {
  const dir = getRunDir();
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch (error) {
    noteSuppressedError("lockfile-reaper.killStaleProcesses", error, "probe");
    return; // No run dir yet — nothing to reap.
  }

  sweepRuntimeLogs(dir, entries);
  const prefix = `${workspaceHash}-`;
  const own = entries.filter(
    (file) =>
      file.endsWith(".json") && (file === `${workspaceHash}.json` || file.startsWith(prefix))
  );
  await Promise.all(own.map((file) => reapLockfile(path.join(dir, file))));
}

/**
 * How long a lease that fails to parse is given to finish being written before it counts as corrupt.
 * @provenance design
 */
const CORRUPT_LEASE_RECHECK_MS = 25;

/** The lease on disk, or null when it is absent or still unparseable on a second read. */
function readLeaseForReap(lockfilePath: string): Partial<LockfileData> | null {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return JSON.parse(readFileSync(lockfilePath, "utf-8")) as Partial<LockfileData>;
    } catch (error) {
      noteSuppressedError("lockfile-reaper.readLeaseForReap", error, "probe");
      if (attempt === 0)
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, CORRUPT_LEASE_RECHECK_MS);
    }
  }
  return null;
}

/**
 * Whether the runtime of a lease judged stale still answers: after a sleep a healthy one
 * looks stale until its next beat. The companion serves TLS with its pinned certificate,
 * which this plain probe cannot speak.
 */
async function stillAnswers(data: Partial<LockfileData>): Promise<boolean> {
  if (data.mode === "companion" || !data.port || !data.authToken) return false;
  const probe = await probeIncumbentHealth({ port: data.port, authToken: data.authToken });
  return probe.ok;
}

async function reapLockfile(lockfilePath: string): Promise<void> {
  const data = readLeaseForReap(lockfilePath);
  if (!data) {
    // Unreadable/corrupt lockfile — drop it.
    safeUnlink(lockfilePath);
    return;
  }

  const decision = decideReap(data, {
    now: Date.now(),
    selfPid: process.pid,
    isAlive: processIsAlive,
    readStart: readPidStartTime
  });

  const pid = typeof data.pid === "number" ? data.pid : 0;

  if ((decision === "reap" || decision === "identity-unproven") && (await stillAnswers(data))) {
    console.log(
      `Runtime pid=${pid} (${path.basename(lockfilePath)}) answers despite a stale lease; not reaping`
    );
    return;
  }

  switch (decision) {
    case "yield-live":
      // A live incumbent still heartbeating — leave it running and its lease
      // intact; reaping it would kill a running session.
      // When authToken+port are present, probe /health so protocol drift is
      // visible instead of silent (never kill on incompatibility). The companion
      // serves TLS with its pinned certificate, which this plain probe cannot speak.
      if (
        data.mode !== "companion" &&
        typeof data.port === "number" &&
        data.port > 0 &&
        typeof data.authToken === "string" &&
        data.authToken.length > 0
      ) {
        void probeIncumbentHealth({ port: data.port, authToken: data.authToken }).then((probe) => {
          if (!probe.compatible) {
            console.warn(
              `Yielding to live runtime pid=${pid} but health incompatible: ${probe.reason ?? "unknown"}`
            );
          }
        });
      }
      console.log(
        `Yielding to live runtime pid=${pid} (${path.basename(lockfilePath)}); not reaping`
      );
      return;
    case "pid-reused":
    case "identity-unproven":
      // The PID names an unrelated process, or we cannot prove it is ours —
      // never signal it; just drop the stale lease.
      console.log(
        `Stale lease for unverified pid=${pid} (${path.basename(lockfilePath)}); dropping, not signalling`
      );
      safeUnlink(lockfilePath);
      return;
    case "skip-self":
    case "remove-stale":
      safeUnlink(lockfilePath);
      return;
    case "reap": {
      const pgid = typeof data.pgid === "number" && data.pgid > 1 ? data.pgid : pid;
      console.log(
        `Reaping orphaned runtime pid=${pid} pgid=${pgid} (${path.basename(lockfilePath)})`
      );
      // Graceful first so it can save state, then escalate without blocking boot.
      killTarget(pgid, pid, "SIGTERM");
      const escalate = setTimeout(() => {
        if (processIsAlive(pid)) killTarget(pgid, pid, "SIGKILL");
      }, REAP_ESCALATE_DELAY_MS);
      escalate.unref?.();
      safeUnlink(lockfilePath);
      return;
    }
  }
}

function killTarget(pgid: number, pid: number, signal: NodeJS.Signals): void {
  // Kill the group first (negative pid), then the process as a fallback.
  try {
    process.kill(-pgid, signal);
  } catch (error) {
    // group may not exist
    noteSuppressedError("lockfile-reaper.killTarget#1", error, "probe");
  }
  try {
    process.kill(pid, signal);
  } catch (error) {
    // already gone
    noteSuppressedError("lockfile-reaper.killTarget#2", error, "probe");
  }
}
