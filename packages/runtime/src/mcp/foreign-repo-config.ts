/**
 * MCP server files another tool keeps in a repository. Mokun reads them as
 * read-only project sources behind the same trust gate as `.mokun/mcp.json`
 * and never writes them.
 */
import fs from "node:fs";
import path from "node:path";

import { isRecord } from "../utils/unknown-record.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { normalizeMcpServers, type NormalizedMcpServer } from "./mcp-config-normalize.js";

/**
 * Project-relative paths in ascending precedence: on a name clash the later file
 * wins over the earlier one, and `.mokun/mcp.json` / `.mokun/mcp.d` win over all.
 */
export const FOREIGN_MCP_CONFIG_FILES = [
  ".vscode/mcp.json",
  ".cursor/mcp.json",
  ".mcp.json"
] as const;

/** An input placeholder of the editor that wrote the file; only that editor can ask the user for it. */
const UNRESOLVABLE_PLACEHOLDER = "${input:";

export interface ForeignMcpConfigRead {
  /** Project-relative, `/`-separated. */
  relPath: string;
  filePath: string;
  servers: NormalizedMcpServer[];
  /** Servers left out because they hold a placeholder Mokun cannot resolve. */
  skipped: { serverName: string; message: string }[];
  /** Set when the file exists but is not JSON: its servers are absent, not removed. */
  error?: string;
}

function readOne(root: string, relPath: string): ForeignMcpConfigRead | undefined {
  const filePath = path.join(root, ...relPath.split("/"));
  if (!fs.statSync(filePath, { throwIfNoEntry: false })?.isFile()) return undefined;
  const read: ForeignMcpConfigRead = { relPath, filePath, servers: [], skipped: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    return { ...read, error: unknownErrorMessage(error, "Unable to read or parse file") };
  }
  if (!isRecord(parsed) || !(isRecord(parsed.mcpServers) || isRecord(parsed.servers))) return read;
  for (const server of normalizeMcpServers(parsed, true) ?? []) {
    if (JSON.stringify(server).includes(UNRESOLVABLE_PLACEHOLDER)) {
      read.skipped.push({
        serverName: server.name,
        message: `Skipped: it uses an input placeholder (${UNRESOLVABLE_PLACEHOLDER}…) that Mokun cannot fill in`
      });
    } else {
      read.servers.push(server);
    }
  }
  return read;
}

/** The foreign config files that exist under `root`, in ascending precedence. */
export function readForeignMcpConfigs(root: string): ForeignMcpConfigRead[] {
  return FOREIGN_MCP_CONFIG_FILES.flatMap((relPath) => readOne(root, relPath) ?? []);
}
