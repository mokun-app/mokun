// ── A GUI runtime's identity and lifetime ──────────────────────────────────
// Wires the lifetime owner (`runtime-lifetime.ts`) to the chats, the lease and the sockets.
import { randomUUID } from "node:crypto";
import path from "node:path";

import {
  agentRunWorkUnderway,
  anyShellTaskRunning,
  defaultProviderId,
  getRunDir,
  importLearningUnderway,
  projectSessionActivity,
  providerCredential,
  resolveSandboxFloor,
  updateLeaseLifetime,
  type RuntimeLeaseFacts,
  type RuntimeLifecyclePort,
  type RuntimeLifetime,
  type SessionActivity
} from "@mokun/runtime";

import { PROTOCOL_VERSION } from "./build-info.js";
import { credentialEvidence } from "./connected-providers-wiring.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { parseParentPidEnv } from "./parent-watchdog.js";
import { createRuntimeLifetime, type RuntimeWork } from "./runtime-lifetime.js";
import { divertStderrToFile, guardStdio } from "./runtime-stdio.js";

/** What `/health` and the lease list beside the protocol version. */
export const RUNTIME_FEATURES: readonly string[] = ["views", "release"];

/** The process that started this runtime, as its watchdog tracks it. */
export function starterPid(env: NodeJS.ProcessEnv = process.env): number {
  return parseParentPidEnv(env.MOKUN_PARENT_PID) ?? process.ppid;
}

/** The one log file of a runtime without a starter to read it. */
export function runtimeLogFile(workspaceHash: string, mode: string): string {
  return path.join(getRunDir(), `${workspaceHash}-${mode}.log`);
}

type WorkHost = Pick<GuiRuntimeContext, "sessionHost"> &
  Partial<
    Pick<
      GuiRuntimeContext,
      "localLibrary" | "projectKnowledgeFreshness" | "docsyncController" | "designSourceSync"
    >
  >;

const DOCSYNC_WORKING: ReadonlySet<string> = new Set(["detecting", "syncing", "searching"]);

/** What someone started and waits for without a chat turn saying so. */
function tasksUnderway(ctx: WorkHost): boolean {
  const subAgents = ctx.sessionHost
    .liveScopes()
    .flatMap((scope) => scope.store.getState().activeSubAgents ?? []);
  return (
    anyShellTaskRunning("awaited") ||
    subAgents.some((agent) => agent.status === "running") ||
    agentRunWorkUnderway(ctx as GuiRuntimeContext)
  );
}

/**
 * What runs on its own, or is reported by its own flag (`downloading`), read from each owner's
 * own state. Request-bound work (import, export, restore) is held by the request itself.
 */
function unattendedWorkUnderway(ctx: WorkHost): boolean {
  const downloads = ctx.localLibrary?.status()?.downloads ?? [];
  return (
    anyShellTaskRunning() ||
    downloads.some(({ phase }) => phase === "running") ||
    (ctx.projectKnowledgeFreshness?.indexing() ?? false) ||
    importLearningUnderway() ||
    (ctx.designSourceSync?.syncing() ?? false) ||
    DOCSYNC_WORKING.has(ctx.docsyncController?.state.state ?? "idle")
  );
}

function chatRows(ctx: WorkHost): SessionActivity[] {
  return Object.values(
    projectSessionActivity(ctx.sessionHost.liveScopes().map((scope) => scope.store))
  );
}

const isWaiting = (row: SessionActivity): boolean => row.status.startsWith("waiting_");

/** Busy as the chats' status says it, plus what runs without a chat turn. */
export function runtimeWork(ctx: WorkHost): RuntimeWork {
  const rows = chatRows(ctx);
  const running = rows.some((row) => row.status === "running");
  if (running || tasksUnderway(ctx) || unattendedWorkUnderway(ctx)) return "working";
  return rows.some(isWaiting) ? "waiting" : "idle";
}

/** `/api/activity` `tasks`: a chat running or asking, or a task of someone's; no housekeeping. */
export function runtimeTasks(ctx: WorkHost): boolean {
  return (
    chatRows(ctx).some((row) => row.status === "running" || isWaiting(row)) || tasksUnderway(ctx)
  );
}

interface SocketOwner {
  heartbeat: { openCount(): number };
}

export interface GuiRuntimeLifecycle extends RuntimeLifecyclePort {
  leaseFacts(): RuntimeLeaseFacts;
  /** The listeners are up: sockets count, and `end` is how this runtime stops. */
  attach(servers: ReadonlyArray<SocketOwner | undefined>, end: () => void): void;
  /** The shutdown begins: requests from here on are refused. */
  closing(): void;
  /** The starter is gone: true when the runtime goes on without it. */
  keepsRunning(): boolean;
}

/** `MOKUN_RUNTIME_IDLE_GRACE_MS`: the idle grace in milliseconds. */
function idleGraceFromEnv(env: NodeJS.ProcessEnv = process.env): number | undefined {
  const value = Number.parseInt(env.MOKUN_RUNTIME_IDLE_GRACE_MS ?? "", 10);
  return value > 0 ? value : undefined;
}

export function createGuiRuntimeLifecycle(
  ctx: GuiRuntimeContext,
  initial: RuntimeLifetime = "owned"
): GuiRuntimeLifecycle {
  guardStdio();
  const instanceId = randomUUID();
  const sandboxFloor = resolveSandboxFloor();
  let control: ReturnType<typeof createRuntimeLifetime> | null = null;
  let ending = false;
  const lifetime = (): RuntimeLifetime => control?.lifetime() ?? initial;
  const handOver = (): boolean => control?.handOver() ?? false;

  return {
    identity: () => ({
      instanceId,
      lifetime: lifetime(),
      sandboxFloor,
      features: [...RUNTIME_FEATURES],
      modelCredential: providerCredential(defaultProviderId(ctx.settings), credentialEvidence(ctx))
    }),
    release: handOver,
    requestStarted: (kind) => control?.request(kind) ?? (() => {}),
    work: () => control?.work() ?? runtimeWork(ctx),
    tasks: () => runtimeTasks(ctx),
    ending: () => ending,
    closing() {
      ending = true;
      control?.stop();
    },
    keepsRunning: handOver,
    leaseFacts: () => ({
      instanceId,
      lifetime: lifetime(),
      protocolVersion: PROTOCOL_VERSION,
      ...(sandboxFloor ? { sandboxFloor } : {}),
      features: [...RUNTIME_FEATURES],
      parentPid: starterPid()
    }),
    attach(servers, end) {
      const graceMs = idleGraceFromEnv();
      control = createRuntimeLifetime(
        {
          clients: () =>
            servers.reduce((sum, server) => sum + (server?.heartbeat.openCount() ?? 0), 0),
          work: () => runtimeWork(ctx),
          shared: () => {
            divertStderrToFile(runtimeLogFile(ctx.workspaceHash, ctx.guiMode));
            updateLeaseLifetime(ctx.workspaceHash, ctx.guiMode, "clients");
            console.error("[gui-server] shared runtime: ends once nothing needs it");
          },
          end: (reason) => {
            console.error(`[gui-server] shared runtime ending (${reason})`);
            end();
          }
        },
        { initial, ...(graceMs ? { graceMs } : {}) }
      );
    }
  };
}
