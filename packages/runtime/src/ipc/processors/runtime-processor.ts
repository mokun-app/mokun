/** The runtime's own lifetime over IPC. */
import type { IpcActionProcessor } from "../action-router.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";

export function runtimeProcessor(
  deps: Pick<IpcServerDeps, "runtimeLifecycle">
): IpcActionProcessor {
  return {
    name: "runtime",
    handle: (method) =>
      Promise.resolve(
        method === "releaseRuntime"
          ? { handled: true, result: { kept: deps.runtimeLifecycle?.release() ?? false } }
          : { handled: false }
      )
  };
}
