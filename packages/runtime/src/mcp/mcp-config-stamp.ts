import fs from "node:fs";

import { projectMcpConfigPaths } from "./mcp-config-watch.js";

/**
 * Change stamp of the project MCP config. The workspace watcher skips `.mokun`,
 * so a repo edit of it would otherwise wait for an unrelated reload.
 */
export function projectMcpConfigStamp(root: string): string {
  return projectMcpConfigPaths(root)
    .map((file) => {
      const stat = fs.statSync(file, { throwIfNoEntry: false });
      return stat ? `${stat.mtimeMs}:${stat.size}` : "-";
    })
    .join("|");
}
