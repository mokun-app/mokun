/**
 * Native half of the MCP Bundle install (`src-tauri/src/mcp_bundle.rs`): the
 * picker grant is consumed in Rust, which previews the archive and keeps its
 * path under an opaque token for the install. The renderer never learns the path.
 */

import { invoke } from "@tauri-apps/api/core";
import { isRecord } from "../../domain/is-record.js";
import { actionResultOf } from "./desktop-action-result.js";

export interface McpBundlePreviewResult {
  token: string;
  /** The runtime's `McpbPreview`, unread. */
  preview: unknown;
}

export async function previewMcpBundleFromGrant(
  connectionId: string,
  grantId: string
): Promise<McpBundlePreviewResult> {
  const response = await invoke<unknown>("preview_mcp_bundle_from_grant", {
    connectionId,
    grantId
  });
  if (!isRecord(response) || typeof response.token !== "string") {
    throw new Error("bundle preview unavailable");
  }
  return { token: response.token, preview: response.preview };
}

export interface McpBundleInstallOutcome {
  success: boolean;
  name?: string;
  error?: string;
}

export async function installMcpBundle(input: {
  connectionId: string;
  token: string;
  expectedDigest: string;
  userConfig: Record<string, unknown>;
  scope: "global" | "project";
  projectId?: string | undefined;
}): Promise<McpBundleInstallOutcome> {
  const response = await invoke<unknown>("install_mcp_bundle", {
    connectionId: input.connectionId,
    token: input.token,
    expectedDigest: input.expectedDigest,
    userConfig: input.userConfig,
    scope: input.scope,
    ...(input.projectId ? { projectId: input.projectId } : {})
  });
  const result = actionResultOf(response);
  return {
    success: result.success === true,
    ...(typeof result.name === "string" ? { name: result.name } : {}),
    ...(typeof result.error === "string" ? { error: result.error } : {})
  };
}
