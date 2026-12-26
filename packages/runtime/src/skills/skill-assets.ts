/** A skill package's asset files: which are embedded as text and which are only listed. */

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

import type { SkillAsset } from "./types.js";
import { entryKind } from "./skill-files.js";
import { realSkillRoot } from "./skill-package-links.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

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

export function loadSkillAssets(sourceDir: string, skillFilePath: string): SkillAsset[] {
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
    noteSuppressedError("skill-assets.scanAssetDir", error, "probe");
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
        noteSuppressedError("skill-assets.scanAssetDir", error, "probe");
      }
    }
  }
}
