import { mcpSecretRefIds, sealMcpServerSecrets } from "./mcp-secret-refs.js";
import {
  mcpServerLaunchDigest,
  readProjectMcpTrust,
  trustProjectMcpServer
} from "./project-trust.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { sharedMcpSecretVault, type McpSecretVault } from "./mcp-secret-vault.js";

import { isBundledMcpName } from "./bundled-mcp.js";
import type { McpServerConfigLocal, McpServerManager } from "./mcp-server-manager.js";

type Vault = Pick<McpSecretVault, "putMany" | "delete" | "persistence">;
type Sealed = { original: McpServerConfigLocal; sealed: McpServerConfigLocal; ids: string[] };

/** A server whose env / headers still hold a plaintext credential, with its sealed twin. */
function sealedTwin(
  server: McpServerConfigLocal
): { twin: Sealed; secrets: Record<string, string> } | undefined {
  if (isBundledMcpName(server.name)) return undefined;
  const { server: sealed, secrets } = sealMcpServerSecrets(server);
  if (Object.keys(secrets).length === 0) return undefined;
  return { twin: { original: server, sealed, ids: Object.keys(secrets) }, secrets };
}

/** The server with each credential value swapped for its reference, where the file still holds the plaintext that was stored. */
function swapStillPlaintext(
  server: McpServerConfigLocal,
  twins: Map<string, Sealed>
): McpServerConfigLocal {
  const twin = twins.get(server.name);
  if (!twin) return server;
  const next = { ...server };
  for (const field of ["env", "headers"] as const) {
    const current = server[field];
    if (!current) continue;
    const swapped = { ...current };
    for (const [key, value] of Object.entries(current)) {
      const stored = twin.original[field]?.[key];
      const sealed = twin.sealed[field]?.[key];
      if (stored === value && sealed !== undefined) swapped[key] = sealed;
    }
    next[field] = swapped;
  }
  return next;
}

/** Where the project trust store lives; its approvals are bound to a server's launch digest. */
export type McpTrustLocation = { configDir: string; workspaceRoot: string };

type Trusted = Parameters<typeof trustProjectMcpServer>[2];

/**
 * Sealing changes a server's launch digest, so a project server the user has
 * not approved is left as written (what the trust prompt shows must not move),
 * and an approved one is approved again in its sealed form.
 */
function approvedOnly(
  twins: Map<string, Sealed>,
  secrets: Record<string, string>,
  trust: McpTrustLocation
): void {
  const approved = readProjectMcpTrust(trust.configDir, trust.workspaceRoot).trustedLaunches;
  for (const [name, twin] of [...twins]) {
    if (approved.get(name) === mcpServerLaunchDigest(twin.original, trust.workspaceRoot)) {
      continue;
    }
    twins.delete(name);
    for (const id of twin.ids) delete secrets[id];
  }
}

/**
 * Plaintext credentials of one scope's `mcp.json` move into the vault and the
 * file keeps references: values are stored first, then the file is rewritten
 * through the manager's atomic read-modify-write and a value is replaced only
 * while it is still the plaintext that was stored. Never throws; the
 * foreign repo files (`.mcp.json`, `.cursor/…`) are not this manager's to write.
 */
export async function sealStoredMcpSecrets(
  manager: McpServerManager,
  scope: "global" | "project",
  vault: Vault = sharedMcpSecretVault(),
  trust?: McpTrustLocation
): Promise<void> {
  try {
    if (vault.persistence() === "memory") return;
    const twins = new Map<string, Sealed>();
    const secrets: Record<string, string> = {};
    for (const server of manager.storedServers(scope)) {
      const found = sealedTwin(server);
      if (!found) continue;
      twins.set(server.name, found.twin);
      Object.assign(secrets, found.secrets);
    }
    if (trust) approvedOnly(twins, secrets, trust);
    if (twins.size === 0) return;
    await vault.putMany(secrets);
    manager.rewriteServers(scope, (server) => swapStillPlaintext(server, twins));
    await dropUnlanded(manager, scope, Object.keys(secrets), vault);
    if (trust) approveSealed(manager, scope, twins, trust);
  } catch (error) {
    noteSuppressedError("mcp-secret-migration", error, "best-effort");
    console.warn(`[mcp-secrets] could not seal ${scope} mcp.json: ${unknownErrorMessage(error)}`);
  }
}

/**
 * Another runtime sharing the config dir may have sealed the same plaintext
 * first: its reference won the file, so ours never landed. Stored values no
 * entry references are dropped again.
 */
async function dropUnlanded(
  manager: McpServerManager,
  scope: "global" | "project",
  minted: string[],
  vault: Vault
): Promise<void> {
  const landed = new Set(manager.storedServers(scope).flatMap((server) => mcpSecretRefIds(server)));
  const orphans = minted.filter((id) => !landed.has(id));
  if (orphans.length > 0) await vault.delete(orphans);
}

function approveSealed(
  manager: McpServerManager,
  scope: "global" | "project",
  twins: Map<string, Sealed>,
  trust: McpTrustLocation
): void {
  for (const server of manager.storedServers(scope)) {
    if (!twins.has(server.name)) continue;
    trustProjectMcpServer(trust.configDir, trust.workspaceRoot, {
      ...server,
      transport: server.transport as Trusted["transport"]
    });
  }
}
