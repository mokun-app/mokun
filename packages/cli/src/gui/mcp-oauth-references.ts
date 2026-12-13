import fs from "node:fs";
import path from "node:path";

import { canonicalMcpEndpoint, noteSuppressedError, readMcpConfigDocument } from "@mokun/runtime";

/** One remote server as OAuth state sees it: the name and the endpoint it signs in to. */
export interface McpOAuthIdentity {
  name: string;
  url: string;
}

/**
 * Every place a server config can live for this install: the global
 * `mcp.json` (read from `configDir`), the chat scratch folder, each chat
 * project and the workspaces the process and the active stack are on.
 */
export function knownMcpConfigRoots(
  configDir: string,
  workspaces: ReadonlyArray<string | undefined>
): string[] {
  const projects = path.join(configDir, "Chat Projects", "Projects");
  const roots = new Set<string>([path.join(configDir, "Chat Workspace")]);
  for (const workspace of workspaces) if (workspace) roots.add(path.resolve(workspace));
  try {
    for (const entry of fs.readdirSync(projects, { withFileTypes: true })) {
      if (entry.isDirectory()) roots.add(path.join(projects, entry.name));
    }
  } catch (error) {
    noteSuppressedError("mcp-oauth-references.roots", error, "probe");
  }
  return [...roots];
}

/** Remote servers of one `mcp.json`, read through the runtime's one normalizer; unreadable → none. */
function remoteServersIn(configFile: string): McpOAuthIdentity[] {
  try {
    const document = readMcpConfigDocument(JSON.parse(fs.readFileSync(configFile, "utf8")));
    return (document?.servers ?? []).flatMap((server) =>
      typeof server.url === "string" && server.url.length > 0
        ? [{ name: server.name, url: server.url }]
        : []
    );
  } catch (error) {
    noteSuppressedError("mcp-oauth-references.read", error, "probe");
    return [];
  }
}

function sameIdentity(a: McpOAuthIdentity, b: McpOAuthIdentity): boolean {
  return a.name === b.name && canonicalMcpEndpoint(a.url) === canonicalMcpEndpoint(b.url);
}

/**
 * True while any known config, enabled or not, still lists the identity: the
 * persisted sign-in is then shared with that config and must stay.
 */
export function isMcpOAuthIdentityReferenced(
  identity: McpOAuthIdentity,
  configDir: string,
  workspaces: ReadonlyArray<string | undefined>
): boolean {
  const files = [
    path.join(configDir, "mcp.json"),
    ...knownMcpConfigRoots(configDir, workspaces).map((root) =>
      path.join(root, ".mokun", "mcp.json")
    )
  ];
  return files.some((file) =>
    remoteServersIn(file).some((server) => sameIdentity(server, identity))
  );
}

/** Every remote server the global config and the chat roots list, once per name and endpoint. */
export function knownMcpOAuthIdentities(configDir: string): McpOAuthIdentity[] {
  const files = [
    path.join(configDir, "mcp.json"),
    ...knownMcpConfigRoots(configDir, []).map((root) => path.join(root, ".mokun", "mcp.json"))
  ];
  const unique: McpOAuthIdentity[] = [];
  for (const server of files.flatMap(remoteServersIn)) {
    if (!unique.some((known) => sameIdentity(known, server))) unique.push(server);
  }
  return unique;
}
