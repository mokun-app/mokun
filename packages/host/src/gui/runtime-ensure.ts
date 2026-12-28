// ── Attach or start ────────────────────────────────────────────────────────
// The one owner of "give me the runtime of this folder": attach to the live one, else
// start a shared runtime that outlives its caller.
import type { ChildProcess } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

import { hashWorkspace, type LockfileData, type RuntimeLifetime } from "@mokun/runtime";

import { getBuildHash, PROTOCOL_VERSION } from "./build-info.js";
import { EXIT_RUNTIME_TAKEN } from "./boot-claim.js";
import type { IncumbentHealthProbe } from "./lockfile-reaper.js";
import { holdRunLock } from "./runtime-claim.js";
import { inspectIncumbent, type HealthProbe, type Incumbent } from "./runtime-incumbent.js";
import { runtimeLogFile } from "./runtime-lifecycle.js";

/**
 * How long `ensure` waits for a runtime to be there: the apps' own ready-line wait.
 * @provenance design
 */
const ENSURE_TIMEOUT_MS = 90_000;
/**
 * Pause between two looks at the lease.
 * @provenance design
 */
const ENSURE_POLL_MS = 150;

export type RuntimeMode = "code" | "chat";

/** The one line `runtime ensure` prints: the ready line, plus what a client should know. */
export interface EnsuredRuntime {
  port: number;
  pid: number;
  token: string;
  buildHash: string | null;
  attached: boolean;
  instanceId: string | null;
  lifetime: RuntimeLifetime;
  features: string[];
  protocolVersion: number | null;
  sandboxFloor: string | null;
  /** `missing`: this runtime has no key for the provider new chats run on; null: it does not say. */
  modelCredential: string | null;
}

export type EnsureError = "protocol_mismatch" | "start_failed" | "timeout";

export type EnsureOutcome =
  | { ok: true; ready: EnsuredRuntime; warning?: string }
  | { ok: false; code: EnsureError; message: string };

export interface EnsureInput {
  /** The folder, already resolved. */
  workspace: string;
  mode: RuntimeMode;
  /** Starts a detached shared runtime whose output goes to `logFile`. */
  launch(logFile: string): ChildProcess;
  timeoutMs?: number;
  probe?: HealthProbe;
}

function readyLine(
  lease: Partial<LockfileData>,
  health: IncumbentHealthProbe,
  attached: boolean
): EnsuredRuntime {
  return {
    port: lease.port!,
    pid: lease.pid!,
    token: lease.authToken!,
    buildHash: lease.buildHash ?? null,
    attached,
    instanceId: lease.instanceId ?? null,
    lifetime: lease.lifetime ?? "owned",
    features: lease.features ?? [],
    protocolVersion: health.protocolVersion ?? null,
    sandboxFloor: lease.sandboxFloor ?? null,
    modelCredential: health.modelCredential ?? null
  };
}

/** What a healthy incumbent means to this caller: only another protocol blocks. */
function attachTo(
  incumbent: Extract<Incumbent, { state: "answering" }>,
  startedPid: number | undefined
): EnsureOutcome {
  const { lease, health } = incumbent;
  if (!health.compatible) {
    return {
      ok: false,
      code: "protocol_mismatch",
      message:
        `The runtime of this folder (pid ${lease.pid}) speaks protocol ` +
        `${health.protocolVersion}, this client ${PROTOCOL_VERSION}. Close it and try again.`
    };
  }
  const drift = lease.buildHash && lease.buildHash !== getBuildHash();
  return {
    ok: true,
    ready: readyLine(lease, health, lease.pid !== startedPid),
    ...(drift
      ? {
          warning:
            "this project is still open in another build of Mokun; close it there to use this one"
        }
      : {})
  };
}

/** The runtime this call started, and whether it ended on its own. */
interface Started {
  child: ChildProcess;
  failed: boolean;
}

function start(input: EnsureInput, logFile: string): Started {
  const started: Started = { child: input.launch(logFile), failed: false };
  started.child.once("error", () => {
    started.failed = true;
  });
  started.child.unref();
  return started;
}

/** Looks, starts at most one runtime at a time, and looks again until one answers. */
async function attachOrStart(input: EnsureInput, hash: string): Promise<EnsureOutcome> {
  const deadline = Date.now() + (input.timeoutMs ?? ENSURE_TIMEOUT_MS);
  const logFile = runtimeLogFile(hash, input.mode);
  let started: Started | null = null;
  while (Date.now() < deadline) {
    const incumbent = await inspectIncumbent(hash, input.mode, input.probe);
    if (incumbent.state === "answering" && incumbent.health.ok) {
      return attachTo(incumbent, started?.child.pid);
    }
    const exit = started?.child.exitCode ?? started?.child.signalCode ?? null;
    // Refused: another start won the folder; its lease is the one to attach to.
    if (exit === EXIT_RUNTIME_TAKEN) started = null;
    else if (started && (started.failed || exit !== null)) {
      return {
        ok: false,
        code: "start_failed",
        message: `The Mokun runtime did not start. Log: ${logFile}`
      };
    }
    if (!started && incumbent.state === "none") started = start(input, logFile);
    await sleep(ENSURE_POLL_MS);
  }
  return { ok: false, code: "timeout", message: `No runtime answered in time. Log: ${logFile}` };
}

export async function ensureRuntime(input: EnsureInput): Promise<EnsureOutcome> {
  const hash = hashWorkspace(input.workspace);
  // Two callers at once: one starts, the other attaches to what it started.
  const release = await holdRunLock(
    `${hash}-${input.mode}.ensure.lock`,
    input.timeoutMs ?? ENSURE_TIMEOUT_MS
  );
  if (!release) {
    return {
      ok: false,
      code: "timeout",
      message: "Another start of this folder is still running."
    };
  }
  try {
    return await attachOrStart(input, hash);
  } finally {
    release();
  }
}
