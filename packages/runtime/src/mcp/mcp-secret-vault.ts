/**
 * Values behind the `${secret:<id>}` references of `mcp.json`
 * (`mcp-secret-refs.ts`), in `<configDir>/mcp-secrets.json`: a sealed value
 * vault (`utils/sealed-value-vault.ts`).
 */

import path from "node:path";

import { getGlobalConfigDirFromEnv } from "@mokun/core";

import {
  hasMcpPlaceholders,
  mcpSecretRefIds,
  resolveMcpServerSecrets,
  type McpSecretBearing
} from "./mcp-secret-refs.js";
import { sharedSealingStore } from "../utils/os-secret-store.js";
import {
  createSealedValueVault,
  type SealedValueVault,
  type SealedValueVaultOptions,
  type VaultPersistence
} from "../utils/sealed-value-vault.js";

export const MCP_SECRETS_FILE = "mcp-secrets.json";
/** Secure-store account of the vault's data key. */
export const MCP_SECRETS_KEY_ACCOUNT = "mcp-secrets-data-key";

export type McpSecretPersistence = VaultPersistence;
export type McpSecretVault = Omit<SealedValueVault, "all">;

export interface McpSecretVaultOptions extends Pick<SealedValueVaultOptions, "store"> {
  configDir: string;
}

export function createMcpSecretVault({ configDir, store }: McpSecretVaultOptions): McpSecretVault {
  return createSealedValueVault({
    file: path.join(configDir, MCP_SECRETS_FILE),
    label: "mcp-secrets",
    keyAccount: MCP_SECRETS_KEY_ACCOUNT,
    store
  });
}

let shared: McpSecretVault | undefined;

/** The process's vault: this machine's config dir and OS store. */
export function sharedMcpSecretVault(): McpSecretVault {
  shared ??= createMcpSecretVault({
    configDir: getGlobalConfigDirFromEnv(),
    store: () => sharedSealingStore(getGlobalConfigDirFromEnv())
  });
  return shared;
}

/** Reads stored values by id; the default is the shared vault, tests inject their own. */
export type McpSecretLookup = (ids: string[]) => Promise<Record<string, string>>;

/**
 * The entry with its placeholders expanded, for the moment a server starts or
 * is probed. An entry without a placeholder is returned as is and never
 * touches the vault (no Keychain prompt); `${env:…}` alone does not either.
 */
export async function expandMcpLaunchSecrets<T extends McpSecretBearing>(
  server: T,
  lookup?: McpSecretLookup
): Promise<T> {
  if (!hasMcpPlaceholders(server)) return server;
  const ids = mcpSecretRefIds(server);
  const stored =
    ids.length === 0 ? {} : await (lookup ?? ((wanted) => sharedMcpSecretVault().get(wanted)))(ids);
  return resolveMcpServerSecrets(server, stored);
}
