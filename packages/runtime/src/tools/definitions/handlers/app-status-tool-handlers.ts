import { renderAppStatus } from "../../../app-help/app-status.js";
import type { BuiltinToolExecutorDeps } from "../builtin-tool-executor.js";

/** `mokun_app_status`: the host's snapshot through the allowlist; null for every other tool. */
export async function handleAppStatusTool(
  name: string,
  deps: Pick<BuiltinToolExecutorDeps, "readAppStatus">
): Promise<string | null> {
  if (name !== "mokun_app_status") return null;
  const snapshot = await deps.readAppStatus?.();
  if (!snapshot) {
    return JSON.stringify({
      success: false,
      error: "This Mokun host does not report its settings."
    });
  }
  return renderAppStatus(snapshot);
}
