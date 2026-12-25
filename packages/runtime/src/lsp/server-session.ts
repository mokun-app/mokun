import path from "node:path";

import { LspClient } from "./client.js";
import { findServerForExtension } from "../diagnostics/lsp-detect.js";
import type { DetectedServer } from "../contracts/lsp-types.js";

const clients = new Map<string, LspClient>();

function clientKey(server: DetectedServer): string {
  return `${server.workspaceRoot}::${server.id}`;
}

export function getLspClientForFile(workspaceRoot: string, filePath: string): LspClient | null {
  const ext = path.extname(filePath).toLowerCase();
  const server = findServerForExtension(workspaceRoot, ext);
  if (!server) return null;

  const key = clientKey(server);
  let client = clients.get(key);
  if (!client) {
    client = new LspClient(server);
    clients.set(key, client);
  }
  return client;
}

export async function shutdownWorkspaceLsp(workspaceRoot: string): Promise<void> {
  const resolved = path.resolve(workspaceRoot);
  const shutdowns: Promise<void>[] = [];
  for (const [key, client] of clients.entries()) {
    if (!key.startsWith(`${resolved}::`)) continue;
    shutdowns.push(client.shutdown());
    clients.delete(key);
  }
  await Promise.allSettled(shutdowns);
}

/** Stops every language server this process started (host exit paths: `disposeRuntimeProcessResources`). */
export async function shutdownAllLsp(): Promise<void> {
  const shutdowns = [...clients.values()].map((client) => client.shutdown());
  clients.clear();
  await Promise.allSettled(shutdowns);
}

/** Test hook — drop cached clients without touching live servers. */
export function resetLspClientsForTests(): void {
  clients.clear();
}
