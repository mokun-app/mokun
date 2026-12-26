/** Which clients a stack's bridge holds for the config just read. */

import { sharedOsSecretStore } from "../utils/os-secret-store.js";
import { CODEGRAPH_SERVER_ID, isCodegraphServer } from "./codegraph-server-identity.js";
import { mcpClientKey, mcpOAuthStorageDir, type EnabledMcpServer } from "./mcp-runtime.js";
import { createToolSurfaceTrust } from "./mcp-tool-surface-trust.js";
import type { McpStackHost } from "./mcp-stack-host.js";
import type { McpStack } from "./mcp-stack.js";

/** The bridge's clients for the config just read: pooled ones are shared, the rest are this stack's. */
export async function attachStackClients(
  stack: McpStack,
  host: McpStackHost,
  mcp: {
    enabled: EnabledMcpServer[];
    mcpOn: boolean;
    awaitingTrust: string[];
  }
): Promise<void> {
  const { bridge, root } = stack;
  await bridge.shutdown();
  bridge.clearClients();
  bridge.getHealth().reset();
  for (const name of mcp.awaitingTrust) bridge.getHealth().markAwaitingTrust(name);
  // Changed tools park under the workspace the pending list reads them from.
  bridge.setToolSurfaceTrust(createToolSurfaceTrust(host.configDir, root));
  const keep = new Set<string>();
  if (mcp.mcpOn) {
    for (const server of mcp.enabled) {
      const key = mcpClientKey(server, root);
      const { client, handle } = host.pool.acquire(key, stack, (holders) =>
        host.io.createClient(server, {
          oauthStorageDir: mcpOAuthStorageDir(host.configDir),
          // OAuth tokens sealed under a Keychain / Secret Service key.
          oauthSecretStore: sharedOsSecretStore(),
          workspaceRoot: root,
          handlers: host.handlersFor(holders)
        })
      );
      bridge.addClient(client, handle, {
        hostOwned: server.kind === "stdio" && server.hostOwned === true
      });
      keep.add(key);
    }
    attachCodeWorkspaceCodegraph(stack, host, mcp.enabled);
  }
  await host.pool.retain(stack, keep);
}

/** Chat never auto-attaches CodeGraph: its watcher writes the shared SQLite DB of a source root open elsewhere. */
function attachCodeWorkspaceCodegraph(
  stack: McpStack,
  host: McpStackHost,
  enabled: EnabledMcpServer[]
): void {
  if (host.isChatMode || enabled.some(isCodegraphServer)) return;
  stack.bridge.addClient(host.createCodegraphClient(stack.root, CODEGRAPH_SERVER_ID), undefined, {
    hostOwned: true
  });
}
