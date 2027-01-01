/**
 * Which installed plugins have a newer version. Mokun only says so: installing
 * it is the user's step, through the same preview as a first install.
 */

import { rmSync } from "node:fs";

import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import {
  readMokunPluginRegistry,
  writeMokunPluginRegistry,
  type MokunPluginRecord
} from "../mokun-plugin-registry.js";
import {
  addDefaultMarketplaces,
  refreshClaudeMarketplaces,
  resolveMarketplacePlugin,
  type MarketplaceOptions
} from "./claude-marketplaces.js";
import { stageClaudePlugin } from "./claude-plugin-stage.js";
import { remoteGitHubCommit } from "./github-repo-fetch.js";
import { getRegistryCache, setRegistryCache } from "./registry-cache.js";

export interface ClaudePluginUpdate {
  name: string;
  /** The new version, when the plugin names one. */
  version?: string;
}

export interface ClaudePluginUpdates {
  updates: ClaudePluginUpdate[];
  /** Plugins whose source did not answer. */
  failed: Array<{ name: string; error: string }>;
  /** Default marketplaces this check put on the list. */
  newMarketplaces: string[];
}

/** Opening the page again within this time does not ask GitHub again. @provenance prior */
const CHECK_TTL_MS = 60 * 60 * 1000;

interface FoundUpdate {
  update: ClaudePluginUpdate;
  /** The installed content it was found for. */
  from: string;
}

/** Same content at a newer commit: remember the commit, so the next check stays cheap. */
function noteCommit(homeDir: string, name: string, commit: string): void {
  writeMokunPluginRegistry(
    homeDir,
    readMokunPluginRegistry(homeDir).map((record) =>
      record.name === name ? { ...record, source: { ...record.source, commit } } : record
    )
  );
}

async function findUpdate(
  record: MokunPluginRecord,
  options: MarketplaceOptions
): Promise<FoundUpdate | undefined> {
  const { marketplace, plugin } = record.source;
  const url =
    marketplace && plugin
      ? (await resolveMarketplacePlugin(marketplace, plugin, options)).url
      : record.source.url;
  const commit = await remoteGitHubCommit(url, options.git);
  if (!commit || commit === record.source.commit) return undefined;
  const found = await stageClaudePlugin(
    { url, ...(marketplace && plugin ? { marketplace, plugin } : {}) },
    options
  );
  if ("choice" in found) return undefined;
  const { fetched, digest, preview } = found.staged;
  rmSync(fetched.cleanupDir, { recursive: true, force: true });
  if (digest === record.digest) {
    noteCommit(options.homeDir, record.name, commit);
    return undefined;
  }
  return {
    from: record.digest,
    update: { name: record.name, ...(preview.version ? { version: preview.version } : {}) }
  };
}

export async function checkClaudePluginUpdates(
  options: MarketplaceOptions & { refresh?: boolean }
): Promise<ClaudePluginUpdates> {
  const { homeDir } = options;
  // Before the cached answer: a list that could not be fetched is tried again on the next look.
  const newMarketplaces = await addDefaultMarketplaces(options);
  const key = `claude-plugin-updates:${homeDir}`;
  type Checked = { found: FoundUpdate[]; failed: ClaudePluginUpdates["failed"] };
  let checked = options.refresh ? undefined : getRegistryCache<Checked>(key);
  if (!checked) {
    await refreshClaudeMarketplaces(options);
    const failed: Checked["failed"] = [];
    const found = await Promise.all(
      readMokunPluginRegistry(homeDir).map(async (record) => {
        try {
          return await findUpdate(record, options);
        } catch (error) {
          noteSuppressedError("claude-plugin-updates.check", error, "best-effort");
          failed.push({ name: record.name, error: unknownErrorMessage(error) });
          return undefined;
        }
      })
    );
    checked = { found: found.filter((item) => item !== undefined), failed };
    setRegistryCache(key, checked, CHECK_TTL_MS);
  }
  const installed = new Set(readMokunPluginRegistry(homeDir).map(({ digest }) => digest));
  return {
    updates: checked.found.filter(({ from }) => installed.has(from)).map(({ update }) => update),
    failed: checked.failed,
    newMarketplaces
  };
}
