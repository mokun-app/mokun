// Which MCP server is the workspace's CodeGraph: the id it attaches under, and the launches that count as it.
import path from "node:path";

import type { EnabledMcpServer } from "./mcp-runtime.js";

/** The id the workspace's own CodeGraph server attaches under in code mode. */
export const CODEGRAPH_SERVER_ID = "codegraph-workspace";

const baseName = (file: string) =>
  path
    .basename(file)
    .toLowerCase()
    .replace(/\.exe$/, "");

/**
 * A configured MCP server that is CodeGraph: the auto-attached id, or one launching it. Configs a
 * user saved with an earlier launch (the `codegraph` binary, or `node …/npm-shim.js`) still count.
 */
export function isCodegraphServer(server: EnabledMcpServer): boolean {
  if (server.name === CODEGRAPH_SERVER_ID) return true;
  if (server.kind !== "stdio") return false;
  if (baseName(server.command) === "codegraph") return true;
  if (baseName(server.command) !== "node") return false;
  const entry = (server.args ?? []).find((arg) => !arg.startsWith("-")) ?? "";
  const file = path.basename(entry);
  return entry.includes("codegraph") && (file === "npm-shim.js" || file === "codegraph.js");
}
