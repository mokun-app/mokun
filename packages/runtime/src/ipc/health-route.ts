import { anySessionBusy } from "../agent/session/session-activity.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";
import type { RuntimeLifecyclePort } from "./runtime-lifecycle-port.js";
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
 */
export function activityBody(deps: IpcServerDeps): Record<string, unknown> {
  const work = deps.runtimeLifecycle?.work();
  const downloads = deps.localLibrary?.status()?.downloads ?? [];
  return {
    busy: anySessionBusy(liveSessionActivity(deps)) || (work !== undefined && work !== "idle"),
    downloading: downloads.some(({ phase }) => phase === "running"),
    ...(work ? { work } : {})
  };
}
