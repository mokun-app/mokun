import type { RuntimeLifecyclePort } from "./runtime-lifecycle-port.js";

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
