/**
 * MCP Bundle install (`.mcpb`): the native file-picker grant is consumed in
 * Rust, which previews the archive and holds its path under a token for the
 * install — the renderer never learns the path (`mcp-bundle-bridge.ts`).
 */

import { uiText } from "../i18n/ui-text.js";
import { pickFile } from "../infrastructure/tauri/desktop-bridge.js";
import {
  installMcpBundle,
  previewMcpBundleFromGrant
} from "../infrastructure/tauri/mcp-bundle-bridge.js";
import { readMcpBundlePreview, type McpBundleActions } from "../features/mcp/mcp-bundle-model.js";

export function mcpBundleActions(
  connectionId: string | null | undefined,
  projectId?: string
): McpBundleActions | null {
  if (!connectionId) return null;
  return {
    pick: async () => {
      const picked = await pickFile({
        title: uiText("mcpBundle.pickerTitle"),
        extensions: ["mcpb", "dxt"],
        purpose: "open"
      });
      if (!picked?.grantId) return null;
      const { token, preview } = await previewMcpBundleFromGrant(connectionId, picked.grantId);
      const read = readMcpBundlePreview(preview);
      if (!read) throw new Error(uiText("mcpBundle.previewFailed"));
      return { token, preview: read };
    },
    install: ({ token, digest, userConfig, scope }) =>
      installMcpBundle({
        connectionId,
        token,
        expectedDigest: digest,
        userConfig,
        scope,
        projectId
      })
  };
}
