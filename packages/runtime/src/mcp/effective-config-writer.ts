import { chmod } from "node:fs/promises";
import path from "node:path";

import { textHasSecret } from "../replay/redaction.js";
import type { EffectiveMcpConfig, McpServerConfig } from "./types.js";
import { openHarnessOwnedDir } from "../tools/workspace-write/harness-fs.js";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export const REDACTED_MCP_VALUE = "<redacted>";

function redactValues(
  record: Record<string, string> | undefined
): Record<string, string> | undefined {
  if (!record) return undefined;
  return Object.fromEntries(Object.keys(record).map((key) => [key, REDACTED_MCP_VALUE]));
}

function redactIfSecret(text: string): string {
  return textHasSecret(text) ? REDACTED_MCP_VALUE : text;
}

/**
 * The server as it may land in the workspace. The effective file lives in
 * `<workspace>/.mokun/` and merges in the user's global config, so env,
 * header and OAuth client-secret values never travel — only their keys.
 * Args and URLs keep their text unless it is secret-shaped (`textHasSecret`).
 */
export function redactMcpServerForDisk(server: McpServerConfig): McpServerConfig {
  const env = redactValues(server.env);
  const headers = redactValues(server.headers);
  return {
    ...server,
    ...(server.args ? { args: server.args.map(redactIfSecret) } : {}),
    ...(server.url ? { url: redactIfSecret(server.url) } : {}),
    ...(env ? { env } : {}),
    ...(headers ? { headers } : {}),
    ...(server.oauth?.clientSecret
      ? { oauth: { ...server.oauth, clientSecret: REDACTED_MCP_VALUE } }
      : {})
  };
}

/**
 * Writes the informational effective config (`mokun mcp build`). Nothing
 * launches servers from this file, so it carries no credential values.
 */
export async function writeEffectiveMcpConfig(
  filePath: string,
  config: EffectiveMcpConfig
): Promise<void> {
  const redacted: EffectiveMcpConfig = {
    ...config,
    servers: config.servers.map(redactMcpServerForDisk)
  };
  const folder = path.dirname(filePath);
  await openHarnessOwnedDir(path.dirname(folder), path.basename(folder));
  writeFileAtomic(filePath, `${JSON.stringify(redacted, null, 2)}\n`, { mode: 0o600 });
  try {
    await chmod(filePath, 0o600);
  } catch (error) {
    noteSuppressedError("effective-config-writer.writeEffectiveMcpConfig", error);
  }
}
