/**
 * Persistent "always allow" list for MCP tool names.
 *
 * Follows the same shape as `shell-allowlist-policy.ts` — a JSON file in the
 * Mokun config directory; the permission middleware reads the loaded list to
 * auto-approve known MCP tools.
 */

import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

const MCP_ALLOWED_TOOLS_FILE = "mcp-allowed-tools.json";

export function normalizeMcpAllowedTools(tools: unknown): string[] {
  if (!Array.isArray(tools)) return [];
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const tool of tools) {
    if (typeof tool !== "string") continue;
    const trimmed = tool.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    normalized.push(trimmed);
  }
  return normalized;
}

function getMcpAllowedToolsPath(configDir: string): string {
  return path.join(configDir, MCP_ALLOWED_TOOLS_FILE);
}

export function loadMcpAllowedTools(configDir: string): string[] {
  const filePath = getMcpAllowedToolsPath(configDir);
  if (!existsSync(filePath)) return [];
  try {
    const raw = JSON.parse(readFileSync(filePath, "utf8")) as unknown;
    if (Array.isArray(raw)) return normalizeMcpAllowedTools(raw);
    if (raw && typeof raw === "object") {
      return normalizeMcpAllowedTools((raw as { allowedTools?: unknown }).allowedTools);
    }
  } catch (error) {
    // Ignore corrupt file; defaults apply.
    noteSuppressedError("mcp-allowlist-policy.loadMcpAllowedTools", error);
  }
  return [];
}

export function saveMcpAllowedTools(configDir: string, tools: string[]): void {
  mkdirSync(configDir, { recursive: true });
  writeFileAtomic(
    getMcpAllowedToolsPath(configDir),
    JSON.stringify(
      {
        schemaVersion: 1,
        allowedTools: normalizeMcpAllowedTools(tools)
      },
      null,
      2
    )
  );
}

export function mergeMcpAllowedTools(existing: string[], incoming: string[]): string[] {
  const merged = new Set([
    ...normalizeMcpAllowedTools(existing),
    ...normalizeMcpAllowedTools(incoming)
  ]);
  return [...merged].sort();
}
