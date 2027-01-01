/**
 * Fetch a plugin into a temporary folder and read it there: what the preview,
 * the install and the update check look at before anything is written. An
 * address that holds several plugins answers with the list to choose from.
 */

import { realpathSync, rmSync } from "node:fs";
import path from "node:path";

import { normalizeSkillIdSegment } from "../../utils/skill-identity.js";
import { mokunPluginsRoot, type MokunPluginSource } from "../mokun-plugin-registry.js";
import { computeSkillPackageDigest } from "../skill-hook-package-digest.js";
import {
  completePluginFolder,
  gitHubTreeUrl,
  marketplaceEntry,
  parseMarketplaceCatalog,
  readMarketplaceFile,
  type MarketplacePlugin
} from "./claude-marketplace-catalog.js";
import { resolveMarketplacePlugin, type MarketplaceOptions } from "./claude-marketplaces.js";
import {
  locateClaudePluginRoots,
  previewClaudePluginDir,
  readClaudePluginManifest,
  type ClaudePluginLocalPreview
} from "./claude-plugin-preview.js";
import { fetchGitHubRepo, type FetchedGitHubRepo } from "./github-repo-fetch.js";

/** Which plugin: an address, or an entry of a marketplace (its name or address). */
export interface ClaudePluginRequest {
  url: string;
  marketplace?: string;
  plugin?: string;
}

/** The plugins of one address, for the user to pick from. */
export interface ClaudePluginChoice {
  /** `owner/repo`. */
  repo: string;
  url: string;
  /** Set when the address is a marketplace: what to name when asking for one of its plugins. */
  marketplace?: string;
  plugins: MarketplacePlugin[];
}

export interface StagedPlugin {
  fetched: FetchedGitHubRepo;
  pluginRoot: string;
  preview: ClaudePluginLocalPreview;
  digest: string;
  source: MokunPluginSource;
  namespace: string;
  installPath: string;
}

export type StagedPluginOrChoice = { staged: StagedPlugin } | { choice: ClaudePluginChoice };

interface FoundRoot {
  pluginRoot: string;
  /** The marketplace entry that describes it. */
  entry?: Record<string, unknown>;
}

/** The one plugin of a fetched repository, or its list of them. */
function findPlugin(fetched: FetchedGitHubRepo, url: string): FoundRoot | ClaudePluginChoice {
  const { sourceDir, owner, repo, ref } = fetched;
  const named = fetched.dir !== "";
  const raw = named ? undefined : readMarketplaceFile(sourceDir);
  const catalog = parseMarketplaceCatalog(raw, { owner, repo, ref });
  let roots: string[] = [];
  let missing: unknown;
  try {
    roots = locateClaudePluginRoots(sourceDir, named);
  } catch (error) {
    missing = error;
  }
  if (roots.length === 1 && (roots[0] === sourceDir || !catalog?.plugins.length)) {
    return { pluginRoot: roots[0]! };
  }
  const at = { repo: `${owner}/${repo}`, url };
  if (raw && catalog?.plugins.length) {
    const [only] = catalog.plugins;
    const here = only?.url === gitHubTreeUrl({ owner, repo, ref }, "");
    if (catalog.plugins.length === 1 && only && here) {
      const entry = marketplaceEntry(raw, only.name);
      return { pluginRoot: sourceDir, ...(entry ? { entry } : {}) };
    }
    return { ...at, marketplace: url, plugins: catalog.plugins };
  }
  if (roots.length === 0) throw missing;
  const plugins = roots.map((root): MarketplacePlugin => {
    const dir = path.relative(fetched.cloneDir, root).split(path.sep).join("/");
    return {
      ...readClaudePluginManifest(root),
      url: gitHubTreeUrl({ owner, repo, ref }, dir)
    };
  });
  return { ...at, plugins };
}

export async function stageClaudePlugin(
  request: ClaudePluginRequest,
  options: MarketplaceOptions
): Promise<StagedPluginOrChoice> {
  const { marketplace, plugin } = request;
  const listed =
    marketplace && plugin
      ? await resolveMarketplacePlugin(marketplace, plugin, options)
      : undefined;
  const url = listed?.url ?? request.url;
  const fetched = await fetchGitHubRepo(url, {
    tempPrefix: "mokun-plugin-",
    ...(options.git ? { git: options.git } : {})
  });
  try {
    const found: FoundRoot | ClaudePluginChoice = listed
      ? { pluginRoot: fetched.sourceDir, entry: listed.entry }
      : findPlugin(fetched, url);
    if ("plugins" in found) {
      rmSync(fetched.cleanupDir, { recursive: true, force: true });
      return { choice: found };
    }
    const { pluginRoot, entry } = found;
    if (entry) completePluginFolder(pluginRoot, entry);
    return { staged: readStaged(fetched, pluginRoot, { ...request, url }, options.homeDir) };
  } catch (error) {
    rmSync(fetched.cleanupDir, { recursive: true, force: true });
    throw error;
  }
}

function readStaged(
  fetched: FetchedGitHubRepo,
  pluginRoot: string,
  { url, marketplace, plugin }: ClaudePluginRequest,
  homeDir: string
): StagedPlugin {
  const preview = previewClaudePluginDir(pluginRoot);
  const digest = computeSkillPackageDigest(realpathSync(pluginRoot));
  if (!digest) throw new Error("The plugin is too large or holds links Mokun cannot pin.");
  const namespace = normalizeSkillIdSegment(fetched.owner);
  const { owner, repo, ref, commit } = fetched;
  return {
    fetched,
    pluginRoot,
    preview,
    digest,
    namespace,
    installPath: path.join(
      mokunPluginsRoot(homeDir),
      namespace,
      normalizeSkillIdSegment(preview.name)
    ),
    source: {
      url,
      owner,
      repo,
      ref,
      dir: path.relative(fetched.cloneDir, pluginRoot).split(path.sep).join("/"),
      ...(commit ? { commit } : {}),
      ...(marketplace && plugin ? { marketplace, plugin } : {})
    }
  };
}
