// ── Who serves this folder ─────────────────────────────────────────────────
// The one judgement of a (workspace, mode) lease that a second start and `runtime ensure`
// share: a runtime that answers is alive whatever its heartbeat says.
import {
  decideReap,
  processIsAlive,
  readPidStartTime,
  readRuntimeLease,
  type LockfileData
} from "@mokun/runtime";

import { probeIncumbentHealth, type IncumbentHealthProbe } from "./lockfile-reaper.js";

export type Incumbent =
  | { state: "none" }
  | { state: "answering"; lease: Partial<LockfileData>; health: IncumbentHealthProbe }
  /** Alive with a fresh heartbeat but not answering: busy, or on its way out. */
  | { state: "silent"; lease: Partial<LockfileData> };

export type HealthProbe = (opts: {
  port: number;
  authToken: string;
}) => Promise<IncumbentHealthProbe>;

export async function inspectIncumbent(
  workspaceHash: string,
  mode: string,
  probe: HealthProbe = probeIncumbentHealth
): Promise<Incumbent> {
  const lease = readRuntimeLease(workspaceHash, mode);
  if (!lease) return { state: "none" };
  const decision = decideReap(lease, {
    now: Date.now(),
    selfPid: process.pid,
    isAlive: processIsAlive,
    readStart: readPidStartTime
  });
  if (decision === "skip-self" || decision === "remove-stale" || decision === "pid-reused") {
    return { state: "none" };
  }
  const health =
    lease.port && lease.authToken
      ? await probe({ port: lease.port, authToken: lease.authToken })
      : undefined;
  // Without a proven process identity, only a healthy answer says the port is still its own.
  if (health?.answered && (health.ok || decision !== "identity-unproven")) {
    return { state: "answering", lease, health };
  }
  return decision === "yield-live" ? { state: "silent", lease } : { state: "none" };
}
