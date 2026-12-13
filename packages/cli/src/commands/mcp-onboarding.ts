import path from "node:path";

import { toPendingMcpServerWire, type McpBuildResult } from "@mokun/runtime";

import { createOnboardingService, type McpRuntimePaths } from "../gui/mcp-runtime.js";

function displayPath(workspaceRoot: string, filePath: string): string {
  const relative = path.relative(workspaceRoot, filePath);
  return relative && !relative.startsWith("..") && !path.isAbsolute(relative) ? relative : filePath;
}

/** Withheld repo servers — name, source and command summary only, never env or header values. */
function pendingLines(paths: McpRuntimePaths, result: McpBuildResult): string[] {
  const entries = (result.pendingServers ?? []).map(toPendingMcpServerWire);
  const line = (entry: (typeof entries)[number]): string =>
    `- ${entry.server.name} [${entry.sourceKind}: ${displayPath(paths.workspaceRoot, entry.sourcePath)}]: ` +
    `${entry.commandSummary}${entry.replacesGlobal ? " (global server runs instead)" : ""}`;
  const pending = entries.filter((entry) => !entry.reservedName);
  const reserved = entries.filter((entry) => entry.reservedName);
  const lines: string[] = [];
  if (pending.length > 0) {
    lines.push("pending (not started until trusted in Mokun):", ...pending.map(line));
  }
  if (reserved.length > 0) {
    lines.push(
      "reserved names (built-in server; a repo server cannot replace it):",
      ...reserved.map(line)
    );
  }
  return lines;
}

/** `mokun mcp build` — writes the effective config the GUI/headless runtime would start. */
export async function runMcpBuildCommand(paths: McpRuntimePaths): Promise<string[]> {
  const result = await createOnboardingService(paths).buildAndWrite();
  return [
    `effective servers: ${result.effective.servers.length}`,
    `pending servers: ${(result.pendingServers ?? []).length}`,
    `validation issues: ${result.issues.length}`,
    `merge warnings: ${result.warnings.length}`,
    `written: ${path.join(paths.workspaceRoot, ".mokun", "mcp.effective.json")}`,
    ...pendingLines(paths, result)
  ];
}

/** `mokun mcp status` */
export async function runMcpStatusCommand(paths: McpRuntimePaths): Promise<string[]> {
  const result = await createOnboardingService(paths).build();
  const lines = [`servers: ${result.effective.servers.length}`];
  for (const server of result.effective.servers) {
    lines.push(`- ${server.name}: ${server.enabled ? "enabled" : "disabled"}`);
  }
  lines.push(...pendingLines(paths, result));
  if (result.warnings.length > 0) {
    lines.push("warnings:");
    for (const warning of result.warnings) {
      lines.push(
        `- ${warning.serverName}: ${warning.reason} (winner: ${warning.winnerPath}, replaced: ${warning.replacedPath})`
      );
    }
  }
  if (result.issues.length > 0) {
    lines.push("issues:");
    for (const issue of result.issues) {
      lines.push(
        `- [${issue.severity}] ${issue.filePath}${issue.serverName ? ` (${issue.serverName})` : ""}: ${issue.message}`
      );
    }
  }
  return lines;
}
