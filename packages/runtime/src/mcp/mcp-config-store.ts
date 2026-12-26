/**
 * The stored `mcp.json` files: read through the one normalizer, changed atomically against what is
 * on disk.
 */

import fs from "node:fs";

import { updateFileAtomic } from "../utils/atomic-write.js";
import { openHarnessOwnedDirSync } from "../utils/harness-fs.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import { readMcpConfigDocument } from "./mcp-config-normalize.js";
import type { McpServerConfigLocal } from "./mcp-server-manager.js";

export type McpConfig = {
  schemaVersion: string;
  servers: McpServerConfigLocal[];
};

/** Credentials live in these files (as references), so only the owner reads them. */
const OWNER_ONLY = { mode: 0o600 } as const;

const emptyMcpConfig = (): McpConfig => ({ schemaVersion: "1.0.0", servers: [] });

/**
 * A stored `mcp.json`, read through the runtime's one normalizer: a
 * hand-written `mcpServers` file lists like a Mokun one (and is rewritten in
 * Mokun's shape on the next edit). No file, a blank one and `{}` are empty;
 * undefined = it holds something this cannot read.
 */
export function readStoredMcpConfig(text: string | undefined): McpConfig | undefined {
  if (text === undefined || text.trim() === "") return emptyMcpConfig();
  try {
    const parsed: unknown = JSON.parse(text);
    if (isRecord(parsed) && Object.keys(parsed).length === 0) return emptyMcpConfig();
    return readMcpConfigDocument(parsed);
  } catch (error) {
    noteSuppressedError("mcp-server-manager.readStoredMcpConfig", error, "probe");
    return undefined;
  }
}

export function readMcpConfigFile(configPath: string): McpConfig {
  const text = fs.existsSync(configPath) ? fs.readFileSync(configPath, "utf-8") : undefined;
  return readStoredMcpConfig(text) ?? emptyMcpConfig();
}

/**
 * Read-modify-write of one config file, atomic and against what is on disk
 * now: several runtimes (every code workspace, the chat runtime) share the
 * global file, and none may write back an older copy over another's change.
 * `change` edits the config in place (a change that throws writes nothing)
 * and may answer `false` for "nothing to do"; the file is written only when
 * its content changed. A file that does not parse reads as empty and is never
 * written over. Returns what `change` answered. `projectRoot` is given for a
 * project file: its `.mokun` is opened before the write.
 */
export function mutateMcpConfig(
  configPath: string,
  projectRoot: (() => string) | undefined,
  change: (cfg: McpConfig) => boolean | void
): boolean {
  let outcome: boolean | undefined;
  updateFileAtomic(
    configPath,
    (current) => {
      const stored = readStoredMcpConfig(current);
      const cfg = stored ?? emptyMcpConfig();
      outcome = change(cfg) !== false;
      if (!outcome) return undefined;
      if (!stored) {
        throw new Error(
          `${configPath} cannot be read as an MCP config, so it was not changed. Fix or remove the file, then try again.`
        );
      }
      const next = JSON.stringify(cfg, null, 2);
      if (current === undefined && cfg.servers.length === 0) return undefined;
      // The project's `.mokun` is a folder of a repository someone else may have written: no link is followed.
      if (projectRoot) openHarnessOwnedDirSync(projectRoot(), ".mokun");
      return next;
    },
    OWNER_ONLY
  );
  return outcome === true;
}
