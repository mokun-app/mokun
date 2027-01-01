/** Claude Code plugins and their marketplaces (`skills/registry/claude-plugin-*.ts`). */

import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { asScalarString } from "../../utils/unknown-record.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";

export const CLAUDE_PLUGIN_METHODS: ReadonlySet<string> = new Set([
  "previewClaudePlugin",
  "installClaudePlugin",
  "listMokunPlugins",
  "uninstallMokunPlugin",
  "setMokunPluginHooks",
  "checkMokunPluginUpdates",
  "listClaudeMarketplaces",
  "addClaudeMarketplace",
  "removeClaudeMarketplace"
]);

export async function handleClaudePlugin(
  deps: Pick<IpcServerDeps, "claudePlugins">,
  method: string,
  params: unknown
): Promise<unknown> {
  const port = deps.claudePlugins;
  if (!port) return { success: false, error: "Plugin installs are not available in this runtime" };
  const input = (params ?? {}) as Record<string, unknown>;
  const field = (key: string) => asScalarString(input[key]).trim();
  const marketplace = field("marketplace");
  const plugin = field("plugin");
  const request = {
    url: field("url"),
    ...(marketplace && plugin ? { marketplace, plugin } : {})
  };
  try {
    switch (method) {
      case "previewClaudePlugin":
        return { success: true, ...(await port.preview(request)) };
      case "installClaudePlugin":
        return await port.install({
          ...request,
          expectedDigest: field("expectedDigest"),
          allowHooks: input["allowHooks"] === true
        });
      case "listMokunPlugins":
        return port.list();
      case "checkMokunPluginUpdates":
        return { success: true, ...(await port.checkUpdates(input["refresh"] === true)) };
      case "listClaudeMarketplaces":
        return port.marketplaces();
      case "addClaudeMarketplace":
        return { success: true, ...(await port.addMarketplace(request.url)) };
    }
    const name = field("name");
    if (!name) return { success: false, error: "A name is required" };
    if (method === "removeClaudeMarketplace") return port.removeMarketplace(name);
    if (method === "setMokunPluginHooks") return port.setHooks(name, input["allowed"] === true);
    return await port.uninstall(name);
  } catch (error) {
    return { success: false, error: unknownErrorMessage(error) };
  }
}
