/**
 * Lazy skill loader — two-phase loading for fast startup.
 *
 * Discovery: only reads frontmatter metadata (name, description, path).
 *   ~10-50x faster than reading full body + scanning assets.
 * On demand: reads full SKILL.md body and scans assets only when
 *   a skill is actually injected into the system prompt.
 *
 * Caching: Content is cached with file-mtime invalidation to avoid redundant
 * disk reads while still picking up edits.
 *
 * Inspired by Roo Code's SkillsManager which stores only metadata ({name, description, path})
 * and calls getSkillContent() lazily when a skill is invoked.
 */

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import type { Skill, SkillAsset, SkillSource } from "./types.js";
import { parseFrontmatter } from "./frontmatter-parser.js";
import { discoverClaudePluginSkillRoots } from "./claude-plugin-skills.js";
import { mirroredMcpSkills } from "./mcp-skill-roots.js";
import { entryKind } from "./skill-files.js";
import { realSkillRoot } from "./skill-package-links.js";
import { findSkillRootDirs, SKILL_FILE } from "./skill-discovery-walk.js";
import {
  metadataToSkill,
  readSkillFileText,
  readSkillMetadata,
  skillInstallRoots,
  type DiscoveredSkillMeta
} from "./skill-metadata.js";
import { getGlobalSkillDiscoveryDirs, getHomeDir } from "../utils/skill-paths.js";
import { skillSurfacesOverlap } from "./skill-surface.js";
import { resolveDesignPackDir } from "../utils/design-pack-dir.js";
import { resolveAppHelpSkillDir } from "../app-help/app-help-skill.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export { readSkillMetadata, type DiscoveredSkillMeta } from "./skill-metadata.js";

// ---------------------------------------------------------------------------
// Cache entry with file-mtime invalidation
// ---------------------------------------------------------------------------

interface CacheEntry {
  skill: Skill;
  mtimeMs: number;
  assetEntries: Map<string, { size: number; mtimeMs: number }>;
}

/** Content cache — key = filePath, value = cached skill + file stats. */
const contentCache = new Map<string, CacheEntry>();

// ---------------------------------------------------------------------------
// Text extensions for asset embedding — the single owner of this list
// ---------------------------------------------------------------------------

/** Asset extensions embedded inline as text; everything else is listed by path only. */
export const SKILL_ASSET_TEXT_EXTENSIONS: ReadonlySet<string> = new Set([
  ".md",
  ".mdx",
  ".txt",
  ".json",
  ".jsonc",
  ".yaml",
  ".yml",
  ".toml",
  ".csv",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".py",
  ".rb",
  ".rs",
  ".go",
  ".swift",
  ".kt",
  ".css",
  ".scss",
  ".less",
  ".html",
  ".htm",
  // .svg and .xml are intentionally excluded: SVG path data and raw XML are
  // verbose, token-expensive, and provide no useful semantic context to the model.
  // Large SVG asset libraries (e.g. design system shapes) can fill the entire
  // token budget with Bézier coordinates, causing 15+ minute prefill times.
  // The model can still reference these files by path from the "not embedded" list.
  ".sh",
  ".bash",
  ".zsh",
  ".fish",
  ".conf",
  ".config",
  ".ini",
  ".env.example",
  ".graphql",
  ".gql"
]);

const MAX_EMBED_BYTES = 64 * 1024; // 64 KB @provenance cap
const SKIP_DIRS = new Set(["node_modules", ".git", ".DS_Store", "__pycache__", ".cache"]);

// ---------------------------------------------------------------------------
// Metadata-only discovery (fast)
// ---------------------------------------------------------------------------

/**
 * Discovery result cache.
 *
 * `discover()` is called from ~16 places (every skills-panel refresh, install,
 * delete, export, file read), and each call re-walked every discovery root and
 * re-read every SKILL.md to parse its frontmatter.
 *
 * A short TTL makes a burst of calls cost one scan, while `clearSkillCache()`
 * (which the GUI's skill-directory watcher already calls on any change) drops
 * it immediately, so edits are never served stale.
 * @provenance design
 */
const DISCOVERY_CACHE_TTL_MS = 2_000;
/** One entry per project root: a chat runtime discovers several projects inside one TTL window. */
const discoveryCache = new Map<string, { at: number; result: DiscoveredSkillMeta[] }>();

/**
 * Discover skills metadata-only: project dirs, then home dirs, then
 * enabled Claude plugin installs. Only reads frontmatter.
 */
export function discoverSkillsMetadata(
  baseDir: string,
  discoveryDirs: string[]
): DiscoveredSkillMeta[] {
  const homeDir = getHomeDir();
  const designPackDir = resolveDesignPackDir();
  const cacheKey = [baseDir, homeDir ?? "", designPackDir ?? "", ...discoveryDirs].join("\0");
  const cached = discoveryCache.get(cacheKey);
  if (cached && Date.now() - cached.at < DISCOVERY_CACHE_TTL_MS) return [...cached.result];

  const all: DiscoveredSkillMeta[] = [];
  let installRoots: readonly string[] | undefined;
  const linkRoots = () => (installRoots ??= skillInstallRoots(baseDir));
  const collect = (root: string, source: SkillSource, workspaceRoot?: string) => {
    for (const skillDir of findSkillRootDirs(root)) {
      const meta = readSkillMetadata(path.join(skillDir, SKILL_FILE), {
        source,
        ...(workspaceRoot ? { workspaceRoot, linkRoots } : {})
      });
      if (meta) all.push(meta);
    }
  };

  for (const dir of discoveryDirs) collect(path.join(baseDir, dir), "project", baseDir);
  for (const globalDir of getGlobalSkillDiscoveryDirs()) collect(globalDir, "global");

  // Claude plugins last: a skill the user installed directly beats a plugin copy.
  for (const plugin of homeDir ? discoverClaudePluginSkillRoots(homeDir, baseDir) : []) {
    const meta = readSkillMetadata(path.join(plugin.skillDir, SKILL_FILE), {
      source: plugin.scope === "user" ? "global" : "project",
      pluginName: plugin.pluginName,
      pluginMarketplace: plugin.pluginMarketplace,
      pluginRoot: plugin.pluginRoot
    });
    if (meta) all.push(meta);
  }

  // Skills of the project's connected MCP servers (`mcp/mcp-skill-mirror.ts`):
  // `remote`, namespaced by server, after everything the user installed.
  for (const mirrored of mirroredMcpSkills(baseDir)) {
    const meta = readSkillMetadata(mirrored.skillFile, {
      source: "remote",
      pluginName: mirrored.server
    });
    if (meta) all.push(meta);
  }

  // The bundled Design tab pack last (read-only, `builtin`): a user skill with
  // the same id overrides it. Its skills are activated structurally by design
  // projects (`SkillService.setStructuralSkills`, which also admits an `auto`
  // project's type skills to `load_skill`), never from the catalog.
  if (designPackDir) collect(path.join(designPackDir, "skills"), "builtin");
  // Mokun's own manual (`app-help/app-help-skill.ts`), read-only and in the
  // model's catalog like any skill; a user skill with the same id overrides it.
  const appHelpDir = resolveAppHelpSkillDir();
  if (appHelpDir) collect(appHelpDir, "builtin");

  // Deduplicate by filePath AND by id-per-surface. Discovery
  // order is the tiebreak, so precedence is the documented one instead of
  // filesystem luck; plugin skills are namespaced (`<plugin>:<skill>`) and
  // cannot shadow others. Same-id skills on disjoint surfaces (`skills-chat/deck`
  // + `skills-code/deck`) both survive — `projectSkillsOntoSurface` picks one.
  const seenPaths = new Set<string>();
  const keptModesById = new Map<string, Array<string | undefined>>();
  const result = all.filter((d) => {
    if (seenPaths.has(d.filePath)) return false;
    const keptModes = keptModesById.get(d.id) ?? [];
    if (keptModes.some((mode) => skillSurfacesOverlap(mode, d.mode))) return false;
    seenPaths.add(d.filePath);
    keptModesById.set(d.id, [...keptModes, d.mode]);
    return true;
  });
  const seenIds = new Set(keptModesById.keys());
  // A legacy id another skill now owns as its real id would disable/resolve the
  // wrong skill — drop it; the real owner keeps that spelling.
  for (const meta of result) {
    if (!meta.legacyIds) continue;
    const kept = meta.legacyIds.filter((legacy) => !seenIds.has(legacy));
    meta.legacyIds = kept.length > 0 ? kept : undefined;
  }
  const now = Date.now();
  for (const [key, entry] of discoveryCache) {
    if (now - entry.at >= DISCOVERY_CACHE_TTL_MS) discoveryCache.delete(key);
  }
  discoveryCache.set(cacheKey, { at: now, result });
  return [...result];
}

// ---------------------------------------------------------------------------
// Lazy content resolution (on-demand with caching)
// ---------------------------------------------------------------------------

/**
 * Resolve full skill content from metadata. Uses file-mtime cache to avoid
 * redundant disk reads. Returns cached content if the file hasn't changed.
 */
export function resolveSkillContent(meta: DiscoveredSkillMeta): Skill {
  const entry = contentCache.get(meta.filePath);

  // Check cache validity via mtime
  if (entry) {
    try {
      const stat = statSync(meta.filePath);
      if (stat.mtimeMs === entry.mtimeMs) {
        // File unchanged — return cached copy
        return cloneSkill(entry.skill);
      }
      // File changed — evict stale entry
      contentCache.delete(meta.filePath);
    } catch {
      // File deleted — evict
      contentCache.delete(meta.filePath);
    }
  }

  // Read full content from disk
  const raw = readSkillFileText(meta.filePath, meta.workspaceRoot);
  if (raw === null) throw new Error(`Skill file is not readable: ${meta.filePath}`);
  const skill = buildSkillFromRaw(raw, meta);

  // Cache the result with file stats
  try {
    const stat = statSync(meta.filePath);
    const assetEntries = new Map<string, { size: number; mtimeMs: number }>();
    for (const asset of skill.assetFiles) {
      try {
        const aStat = statSync(path.join(meta.sourceDir, asset.relativePath));
        assetEntries.set(asset.relativePath, { size: aStat.size, mtimeMs: aStat.mtimeMs });
      } catch (error) {
        noteSuppressedError("lazy-loader.resolveSkillContent#1", error, "probe");
      }
    }
    contentCache.set(meta.filePath, {
      skill,
      mtimeMs: stat.mtimeMs,
      assetEntries
    });
  } catch (error) {
    // cache failure is non-fatal
    noteSuppressedError("lazy-loader.resolveSkillContent#2", error);
  }

  return cloneSkill(skill);
}

/**
 * Resolve only the SKILL.md body text (no assets). Faster than full resolution.
 * Cached separately for injection scenarios that don't need assets.
 */
const bodyCache = new Map<string, { body: string; mtimeMs: number }>();

export function resolveSkillBody(meta: DiscoveredSkillMeta): string {
  const entry = bodyCache.get(meta.filePath);
  if (entry) {
    try {
      const stat = statSync(meta.filePath);
      if (stat.mtimeMs === entry.mtimeMs) {
        return entry.body;
      }
      bodyCache.delete(meta.filePath);
    } catch {
      bodyCache.delete(meta.filePath);
    }
  }

  const raw = readSkillFileText(meta.filePath, meta.workspaceRoot);
  if (raw === null) throw new Error(`Skill file is not readable: ${meta.filePath}`);
  const { body } = parseFrontmatter(raw);
  const trimmed = body.trim();

  try {
    const stat = statSync(meta.filePath);
    bodyCache.set(meta.filePath, { body: trimmed, mtimeMs: stat.mtimeMs });
  } catch (error) {
    noteSuppressedError("lazy-loader.resolveSkillBody", error);
  }

  return trimmed;
}

/**
 * Clear all caches. Useful for testing or when skills directory is restructured.
 */
export function clearSkillCache(): void {
  contentCache.clear();
  bodyCache.clear();
  discoveryCache.clear();
}

// ---------------------------------------------------------------------------
// Full skill builder (called only on first injection)
// ---------------------------------------------------------------------------

function buildSkillFromRaw(raw: string, meta: DiscoveredSkillMeta): Skill {
  const { body } = parseFrontmatter(raw);
  const content = body.trim();
  const contentIndex = content ? raw.indexOf(content) : -1;

  return {
    ...metadataToSkill(meta),
    content,
    contentByteOffset:
      contentIndex >= 0 ? Buffer.byteLength(raw.slice(0, contentIndex), "utf8") : undefined,
    slashCommand: meta.slashCommand
      ? meta.slashCommand.startsWith("/")
        ? meta.slashCommand
        : `/${meta.slashCommand}`
      : undefined,
    assetFiles: loadSkillAssets(meta.sourceDir, meta.filePath)
  };
}

function loadSkillAssets(sourceDir: string, skillFilePath: string): SkillAsset[] {
  const assets: SkillAsset[] = [];
  if (!existsSync(sourceDir)) return assets;
  const realRoot = realSkillRoot(sourceDir);
  scanAssetDir(sourceDir, sourceDir, skillFilePath, assets, realRoot, new Set([realRoot]));
  return assets;
}

function scanAssetDir(
  baseDir: string,
  currentDir: string,
  skillFilePath: string,
  out: SkillAsset[],
  realRoot: string,
  /** Real paths of the linked folders being walked — a link back up the tree ends there. */
  ancestors: ReadonlySet<string>
): void {
  let entries;
  try {
    entries = readdirSync(currentDir, { withFileTypes: true });
  } catch (error) {
    noteSuppressedError("lazy-loader.scanAssetDir", error, "probe");
    return;
  }

  for (const entry of entries) {
    if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;

    const fullPath = path.join(currentDir, entry.name);

    // In-package links count as what they point to; links leaving the package stay out.
    const kind = entryKind(entry, fullPath, realRoot);
    if (kind === "dir") {
      const linked = entry.isSymbolicLink() ? realpathSync(fullPath) : null;
      if (linked && ancestors.has(linked)) continue;
      const walking = linked ? new Set([...ancestors, linked]) : ancestors;
      scanAssetDir(baseDir, fullPath, skillFilePath, out, realRoot, walking);
    } else if (kind === "file") {
      if (fullPath === skillFilePath) continue;

      const relativePath = path.relative(baseDir, fullPath);
      const ext = path.extname(entry.name).toLowerCase();

      if (!SKILL_ASSET_TEXT_EXTENSIONS.has(ext)) {
        out.push({ relativePath, content: null });
        continue;
      }

      try {
        const stat = statSync(fullPath);
        if (stat.size > MAX_EMBED_BYTES) {
          out.push({ relativePath, content: null });
          continue;
        }
        const content = readFileSync(fullPath, "utf-8");
        out.push({ relativePath, content });
      } catch (error) {
        // skip unreadable
        noteSuppressedError("lazy-loader.scanAssetDir", error, "probe");
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Utility
// ---------------------------------------------------------------------------

/** Shallow clone a Skill to prevent cache mutation. */
function cloneSkill(skill: Skill): Skill {
  return {
    ...skill,
    assetFiles: [...skill.assetFiles].map((a) => ({ ...a }))
  };
}
