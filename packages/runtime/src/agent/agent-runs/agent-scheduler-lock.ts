// ── Scheduler lease ─────────────────────────────────────────────────────────
// RuntimeManager may keep two chat runtimes on one config dir; both read the
// same agent definitions and ledger, so only one may fire schedules and folder
// triggers. The lease itself is `platform/named-lease.ts` `createNamedLease`; this names
// it: one per config dir (chat) or per code workspace.
import { createHash } from "node:crypto";
import path from "node:path";

import {
  createNamedLease,
  type NamedLease,
  type NamedLeaseOptions
} from "../../platform/named-lease.js";

export type SchedulerLock = NamedLease;
export type SchedulerLockOptions = NamedLeaseOptions;

/**
 * One lease per config dir for the chat runtime (the file it always used) and
 * one per workspace for a code runtime: a code workspace's triggers are its
 * own, so its lease never blocks the chat runtime's or another workspace's.
 */
export function schedulerLockPath(
  configDir: string,
  scope: { mode: "chat" } | { mode: "code"; workspaceRoot: string } = { mode: "chat" }
): string {
  if (scope.mode === "chat") return path.join(configDir, "agent-runs", "scheduler.lock");
  const key = createHash("sha256").update(path.resolve(scope.workspaceRoot)).digest("hex");
  return path.join(configDir, "agent-runs", `scheduler-code-${key.slice(0, 16)}.lock`);
}

export function createSchedulerLock(file: string, options: SchedulerLockOptions): SchedulerLock {
  return createNamedLease(file, options);
}
