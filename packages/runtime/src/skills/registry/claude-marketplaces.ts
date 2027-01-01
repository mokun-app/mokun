/**
 * The plugin marketplaces Mokun lists: those Claude Code knows, read from its
 * own copies, and those the user added in Mokun. Mokun keeps the catalog of
 * its own ones in `<configDir>/plugins/marketplaces.json` and never writes a
 * Claude file.
 */

import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";

import { writeFileAtomic } from "../../utils/atomic-write.js";
import { asScalarString, isRecord } from "../../utils/unknown-record.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { mokunPluginsRoot } from "../mokun-plugin-registry.js";
import {
  marketplaceEntry,
  parseMarketplaceCatalog,
  readMarketplaceFile,
  type MarketplaceCatalog,
  type MarketplaceRepo
} from "./claude-marketplace-catalog.js";
import {
  fetchGitHubRepo,
  parseGitHubRepoSource,
  remoteGitHubCommit,
  type GitRunner
} from "./github-repo-fetch.js";

export interface MarketplaceOptions {
  homeDir: string;
  git?: GitRunner;
}

export interface ClaudeMarketplace extends MarketplaceCatalog {
  /** Who added it; one of Claude Code's is removed there. */
  origin: "claude-code" | "mokun";
  /** `owner/repo` when it is on GitHub. */
  repo?: string;
}

export interface ClaudeMarketplaceList {
  marketplaces: ClaudeMarketplace[];
  /** Anthropic's own ones, each offered while it is not in the list: taken off, or not fetched yet. */
  suggested: Array<{ name: string; owner: string; url: string }>;
}

/** Where a marketplace plugin installs from, and the entry that describes it. */
export interface MarketplacePluginTarget {
  url: string;
  entry: Record<string, unknown>;
}

interface LoadedMarketplace {
  raw: Record<string, unknown>;
  origin: ClaudeMarketplace["origin"];
  home?: MarketplaceRepo;
}

interface StoredMarketplace {
  url: string;
  owner: string;
  repo: string;
  ref: string;
  commit?: string;
  raw: Record<string, unknown>;
}

/** Listed without being added; their plugins are fetched like any other. */
const DEFAULT_MARKETPLACES = [
  {
    name: "claude-plugins-official",
    owner: "Anthropic",
    url: "https://github.com/anthropics/claude-plugins-official"
  },
  {
    name: "claude-community",
    owner: "Anthropic",
    url: "https://github.com/anthropics/claude-plugins-community"
  }
];

function readJsonRecord(file: string): Record<string, unknown> {
  if (!existsSync(file)) return {};
  try {
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
    return isRecord(raw) ? raw : {};
  } catch (error) {
    noteSuppressedError("claude-marketplaces.readJson", error, "probe");
    return {};
  }
}

const storeFile = (homeDir: string) => path.join(mokunPluginsRoot(homeDir), "marketplaces.json");

function readStore(homeDir: string): StoredMarketplace[] {
  const { marketplaces: list } = readJsonRecord(storeFile(homeDir));
  return (Array.isArray(list) ? list : []).filter(isRecord).flatMap((item) => {
    const raw = item["raw"];
    if (!isRecord(raw) || !parseMarketplaceCatalog(raw, undefined)) return [];
    const field = (key: string) => asScalarString(item[key]);
    const commit = field("commit");
    return [
      {
        url: field("url"),
        owner: field("owner"),
        repo: field("repo"),
        ref: field("ref"),
        ...(commit ? { commit } : {}),
        raw
      }
    ];
  });
}

/** Names of default marketplaces the user took off the list. */
function readRemoved(homeDir: string): string[] {
  const { removed } = readJsonRecord(storeFile(homeDir));
  return Array.isArray(removed) ? removed.filter((name) => typeof name === "string") : [];
}

function writeStore(
  homeDir: string,
  marketplaces: readonly StoredMarketplace[],
  removed: readonly string[] = readRemoved(homeDir)
): void {
  const content = { version: 1, marketplaces, ...(removed.length > 0 ? { removed } : {}) };
  writeFileAtomic(storeFile(homeDir), `${JSON.stringify(content, null, 2)}\n`);
}

/** Marketplaces of Claude Code's own list, each from the copy Claude Code keeps up to date. */
function claudeCodeMarketplaces(homeDir: string): LoadedMarketplace[] {
  const known = readJsonRecord(path.join(homeDir, ".claude", "plugins", "known_marketplaces.json"));
  return Object.values(known).flatMap((item): LoadedMarketplace[] => {
    if (!isRecord(item) || typeof item["installLocation"] !== "string") return [];
    const raw = readMarketplaceFile(item["installLocation"]);
    if (!raw) return [];
    const source = isRecord(item["source"]) ? item["source"] : {};
    const address = asScalarString(source["repo"]) || asScalarString(source["url"]);
    const repo = address ? parseGitHubRepoSource(address) : null;
    return [
      {
        raw,
        origin: "claude-code",
        ...(repo
          ? { home: { owner: repo.owner, repo: repo.repo, ref: asScalarString(source["ref"]) } }
          : {})
      }
    ];
  });
}

/** One marketplace per name; Claude Code's copy wins because it keeps it current. */
function loadMarketplaces(homeDir: string): Map<string, LoadedMarketplace> {
  const own = readStore(homeDir).map(({ raw, owner, repo, ref }): LoadedMarketplace => ({
    raw,
    origin: "mokun",
    home: { owner, repo, ref }
  }));
  const byName = new Map<string, LoadedMarketplace>();
  for (const loaded of [...own, ...claudeCodeMarketplaces(homeDir)]) {
    const name = parseMarketplaceCatalog(loaded.raw, loaded.home)?.name;
    if (name) byName.set(name, loaded);
  }
  return byName;
}

function missingDefaults(homeDir: string): typeof DEFAULT_MARKETPLACES {
  const loaded = loadMarketplaces(homeDir);
  const homes = [...loaded.values()].flatMap(({ home }) => (home ? [home] : []));
  return DEFAULT_MARKETPLACES.filter(({ name, url }) => {
    const source = parseGitHubRepoSource(url);
    return !loaded.has(name) && !(source && homes.some((home) => sameRepo(home, source)));
  });
}

export function listClaudeMarketplaces(homeDir: string): ClaudeMarketplaceList {
  const marketplaces = [...loadMarketplaces(homeDir).values()].flatMap(({ raw, home, origin }) => {
    const catalog = parseMarketplaceCatalog(raw, home);
    return catalog
      ? [{ ...catalog, origin, ...(home ? { repo: `${home.owner}/${home.repo}` } : {}) }]
      : [];
  });
  // The reviewed list leads; the open one, by far the longest, does not bury what the user added.
  const rank = (name: string) =>
    name === DEFAULT_MARKETPLACES[0]?.name ? 0 : name === DEFAULT_MARKETPLACES[1]?.name ? 2 : 1;
  marketplaces.sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
  return { marketplaces, suggested: missingDefaults(homeDir) };
}

async function fetchMarketplace(url: string, git?: GitRunner): Promise<StoredMarketplace> {
  const fetched = await fetchGitHubRepo(url, {
    tempPrefix: "mokun-marketplace-",
    ...(git ? { git } : {})
  });
  try {
    const raw = readMarketplaceFile(fetched.sourceDir);
    if (!raw || !parseMarketplaceCatalog(raw, undefined)) {
      throw new Error(`${fetched.owner}/${fetched.repo} has no plugin list for Claude Code.`);
    }
    const { owner, repo, ref, commit } = fetched;
    return { url, owner, repo, ref, ...(commit ? { commit } : {}), raw };
  } finally {
    rmSync(fetched.cleanupDir, { recursive: true, force: true });
  }
}

const sameRepo = (a: { owner: string; repo: string }, b: { owner: string; repo: string }) =>
  `${a.owner}/${a.repo}`.toLowerCase() === `${b.owner}/${b.repo}`.toLowerCase();

const nameOf = (stored: StoredMarketplace) => asScalarString(stored.raw["name"]);

export async function addClaudeMarketplace(
  url: string,
  { homeDir, git }: MarketplaceOptions
): Promise<{ name: string }> {
  const added = await fetchMarketplace(url, git);
  const name = nameOf(added);
  const taken = loadMarketplaces(homeDir).get(name);
  if (taken && !(taken.home && sameRepo(taken.home, added))) {
    throw new Error(`Another marketplace is already named "${name}". Remove it first.`);
  }
  if (taken?.origin !== "claude-code") {
    const others = readStore(homeDir).filter((item) => nameOf(item) !== name);
    const removed = readRemoved(homeDir).filter((item) => item !== name);
    writeStore(homeDir, [...others, added], removed);
  }
  return { name };
}

export function removeClaudeMarketplace(
  homeDir: string,
  name: string
): { success: boolean; error?: string } {
  const stored = readStore(homeDir);
  const left = stored.filter((item) => nameOf(item) !== name);
  if (left.length === stored.length) {
    return { success: false, error: `Mokun did not add a marketplace named "${name}".` };
  }
  const isDefault = DEFAULT_MARKETPLACES.some((item) => item.name === name);
  writeStore(homeDir, left, [...readRemoved(homeDir), ...(isDefault ? [name] : [])]);
  return { success: true };
}

/** Fetch the default marketplaces that are missing and were not taken off; returns the new ones. */
export async function addDefaultMarketplaces(options: MarketplaceOptions): Promise<string[]> {
  const removed = new Set(readRemoved(options.homeDir));
  const missing = missingDefaults(options.homeDir).filter(({ name }) => !removed.has(name));
  const added = await Promise.all(
    missing.map(async ({ url }) => {
      try {
        return [(await addClaudeMarketplace(url, options)).name];
      } catch (error) {
        console.warn(`[plugins] no list from ${url}: ${unknownErrorMessage(error)}`);
        return [];
      }
    })
  );
  return added.flat();
}

/** Fetch the catalogs Mokun keeps again where the repository moved on. */
export async function refreshClaudeMarketplaces({
  homeDir,
  git
}: MarketplaceOptions): Promise<void> {
  const fresh = await Promise.all(
    readStore(homeDir).map(async (stored) => {
      try {
        const commit = await remoteGitHubCommit(stored.url, git);
        return commit === stored.commit ? stored : await fetchMarketplace(stored.url, git);
      } catch (error) {
        console.warn(
          `[plugins] keeping the last list of ${stored.url}: ${unknownErrorMessage(error)}`
        );
        return stored;
      }
    })
  );
  // The list may have changed while the network answered.
  const byUrl = new Map(fresh.map((item) => [item.url, item]));
  if (fresh.length > 0) {
    writeStore(
      homeDir,
      readStore(homeDir).map((item) => byUrl.get(item.url) ?? item)
    );
  }
}

/** `marketplace` is a listed name, or the address of one the user only looked at. */
export async function resolveMarketplacePlugin(
  marketplace: string,
  plugin: string,
  { homeDir, git }: MarketplaceOptions
): Promise<MarketplacePluginTarget> {
  let loaded: LoadedMarketplace | undefined = loadMarketplaces(homeDir).get(marketplace);
  if (!loaded && parseGitHubRepoSource(marketplace)) {
    const { raw, owner, repo, ref } = await fetchMarketplace(marketplace, git);
    loaded = { raw, origin: "mokun", home: { owner, repo, ref } };
  }
  if (!loaded) throw new Error(`There is no marketplace named "${marketplace}".`);
  const entry = marketplaceEntry(loaded.raw, plugin);
  const url = parseMarketplaceCatalog(loaded.raw, loaded.home)?.plugins.find(
    (item) => item.name === plugin
  )?.url;
  if (!entry) throw new Error(`"${marketplace}" no longer lists a plugin named "${plugin}".`);
  if (!url) throw new Error(`"${plugin}" is not on GitHub, so only Claude Code can install it.`);
  return { url, entry };
}
