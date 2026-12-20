import {
  installMcpBundle,
  mcpBundlesRoot,
  previewMcpBundle,
  type IpcServerDeps
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";

/** `.mcpb` bundles install under the app's config dir, whichever project adds the server. */
export function mcpBundleIpcDeps(
  ctx: GuiRuntimeContext
): Required<Pick<IpcServerDeps, "previewMcpBundle" | "installMcpBundle">> {
  const host = () => ({ bundlesRoot: mcpBundlesRoot(ctx.configDir) });
  return {
    previewMcpBundle: (archivePath) => previewMcpBundle(archivePath, host()),
    installMcpBundle: (input) => installMcpBundle(input, host())
  };
}
