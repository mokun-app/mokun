import { anySessionBusy } from "../agent/session/session-activity.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";
import type { IpcClientAuthTier } from "./method-risk-map.js";
import type { RuntimeLifecyclePort } from "./runtime-lifecycle-port.js";
import { runningWork } from "./running-work.js";
import { liveSessionActivity } from "./state-snapshot.js";

/** The `/health` answer every caller gets; what only some may see is added by the server. */
export function healthBody(
  deps: { buildHash?: string; runtimeLifecycle?: RuntimeLifecyclePort },
  protocolVersion: number,
  /** A local caller learns what this runtime can do; `views`: the listener serves them. */
  caller: { local: boolean; views: boolean }
): Record<string, unknown> {
  const identity = caller.local ? deps.runtimeLifecycle?.identity() : undefined;
  const views = caller.local && caller.views ? { features: ["views"] } : {};
  return {
    ok: true,
    pid: process.pid,
    buildHash: deps.buildHash ?? null,
    protocolVersion,
    host: process.platform === "darwin" ? "mac" : "pc",
    ...(identity ?? views)
  };
}

/**
 * The `/api/activity` answer. `busy`: stopping this runtime now would lose something (the
 * lifetime rule's own `work`, or a chat running elsewhere that this runtime reports).
 * `tasks`: the part of it a person waits for, so a sleep guard can leave housekeeping out.
 * `running`: what a quit ends, by name, for this computer's own clients only.
 */
export function activityBody(
  deps: IpcServerDeps,
  tier: IpcClientAuthTier
): Record<string, unknown> {
  const lifecycle = deps.runtimeLifecycle;
  const work = lifecycle?.work();
  const chatBusy = anySessionBusy(liveSessionActivity(deps));
  const downloads = deps.localLibrary?.status()?.downloads ?? [];
  return {
    busy: chatBusy || (work !== undefined && work !== "idle"),
    ...(lifecycle ? { tasks: chatBusy || lifecycle.tasks() } : {}),
    downloading: downloads.some(({ phase }) => phase === "running"),
    ...(work ? { work } : {}),
    ...(tier === "local" ? { running: runningWork(deps) } : {})
  };
}
