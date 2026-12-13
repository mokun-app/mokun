/**
 * Boot sweep `mcp-oauth-rename-v1`: the name-keyed OAuth state files
 * (`mcp-oauth/<server>.json`) of the servers the global and chat configs list
 * get the endpoint-bound name (`adoptLegacyMcpOAuthFile`, the rule a server's
 * first connect applies). A rename only: token contents are never read or
 * rewritten, and a file that does not record the server's endpoint stays.
 */
import { existsSync } from "node:fs";
import path from "node:path";

import { adoptLegacyMcpOAuthFile, mcpOAuthStoragePath, nameKeyedCandidates } from "@mokun/runtime";

import { knownMcpOAuthIdentities, type McpOAuthIdentity } from "./mcp-oauth-references.js";
import { mcpOAuthStorageDir } from "./mcp-runtime.js";
import { backupJsonOnce, readMigrationJournal } from "./migrations-journal.js";
import { runJournaled, type SessionSweepOptions } from "./migrations-session-sweeps.js";

export const MCP_OAUTH_RENAME_MIGRATION_ID = "mcp-oauth-rename-v1";

interface PlannedRename {
  server: McpOAuthIdentity;
  from: string[];
  to: string;
}

function plannedRenames(storageDir: string, servers: McpOAuthIdentity[]): PlannedRename[] {
  return servers.flatMap((server) => {
    const to = mcpOAuthStoragePath(server.name, storageDir, server.url);
    const from = nameKeyedCandidates(server.name, storageDir).filter((file) => existsSync(file));
    return from.length > 0 && !existsSync(to) ? [{ server, from, to }] : [];
  });
}

/** Rename the matching name-keyed files once; files left behind are listed in the journal. */
export function runMcpOAuthRenameSweep(
  opts: Pick<SessionSweepOptions, "configDir" | "beforeApply">
): void {
  if (readMigrationJournal(opts.configDir).completed.includes(MCP_OAUTH_RENAME_MIGRATION_ID))
    return;
  try {
    const storageDir = mcpOAuthStorageDir(opts.configDir);
    const planned = plannedRenames(storageDir, knownMcpOAuthIdentities(opts.configDir));
    const names = (rename: PlannedRename) => ({
      from: rename.from.map((file) => path.basename(file)),
      to: path.basename(rename.to)
    });
    runJournaled(
      opts,
      MCP_OAUTH_RENAME_MIGRATION_ID,
      planned.map((rename) => names(rename).to),
      () => {
        if (planned.length === 0) return;
        // The pre-image of a rename is the old file name; the files' contents stay where they are.
        backupJsonOnce(
          opts.configDir,
          MCP_OAUTH_RENAME_MIGRATION_ID,
          "renames.json",
          planned.map(names)
        );
        for (const { server } of planned) {
          adoptLegacyMcpOAuthFile(server.name, storageDir, server.url);
        }
        return planned
          .filter(({ to }) => !existsSync(to))
          .flatMap(({ from }) => from.map((file) => path.basename(file)));
      }
    );
  } catch (error) {
    console.error(
      `[migrations] ${MCP_OAUTH_RENAME_MIGRATION_ID} incomplete (retried next boot):`,
      error
    );
  }
}
