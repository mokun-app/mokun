/**
 * MCP config files other editors keep in a project, as project-relative paths
 * in ascending precedence: on a name clash the later file wins over the earlier
 * one, and `.mokun/mcp.json` / `.mokun/mcp.d` win over all.
 */
export const FOREIGN_MCP_CONFIG_FILES = [
  ".vscode/mcp.json",
  ".cursor/mcp.json",
  ".mcp.json"
] as const;
