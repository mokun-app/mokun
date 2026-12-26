import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { chatProjectRootOf } from "../workspace/chat-session-layout.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  PROJECT_DESIGN_SYSTEM_DIR,
  PROJECT_DESIGN_SYSTEM_FILE,
  readDesignPackSystemMarkdown
} from "./design-pack.js";
import { resolveDesignPackDir } from "../utils/design-pack-dir.js";
import { designSystemApplies } from "./design-project-fact.js";
import { readDesignProjectFact } from "../tools/artifact/page-medium.js";
import { designThemeFromCss, designThemeFromTokens } from "./design-system-theme.js";
import type { DesignSystemTheme, ProjectDesignSystemTheme } from "./design-system-theme-types.js";
import { parseDesignTokens } from "./design-system-tokens.js";

/** The largest token file read; a bigger one is no hand-written token source. */
const MAX_TOKEN_FILE_BYTES = 512 * 1024; // @provenance cap

function readSmallFile(file: string): string | null {
  const stat = statSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.size > MAX_TOKEN_FILE_BYTES) return null;
  try {
    return readFileSync(file, "utf8");
  } catch (error) {
    noteSuppressedError("design-system-theme-source.read", error, "probe");
    return null;
  }
}

/** Shallowest file named `name` under `dir` (breadth-first, a few levels). */
function shallowestFile(dir: string, name: string, maxDepth = 3): string | null {
  let level = [dir];
  for (let depth = 0; depth <= maxDepth && level.length > 0; depth += 1) {
    const next: string[] = [];
    for (const current of level.sort()) {
      let entries;
      try {
        entries = readdirSync(current, { withFileTypes: true });
      } catch (error) {
        noteSuppressedError("design-system-theme-source.scan", error, "probe");
        continue;
      }
      if (entries.some((entry) => entry.isFile() && entry.name === name)) {
        return path.join(current, name);
      }
      for (const entry of entries) {
        if (entry.isDirectory() && !entry.name.startsWith("."))
          next.push(path.join(current, entry.name));
      }
    }
    level = next;
  }
  return null;
}

function themeFromFile(file: string | null): DesignSystemTheme | null {
  if (!file) return null;
  const content = readSmallFile(file);
  if (content === null) return null;
  if (file.endsWith(".json")) {
    try {
      return designThemeFromTokens(parseDesignTokens(JSON.parse(content) as unknown));
    } catch (error) {
      noteSuppressedError("design-system-theme-source.json", error, "probe");
      return null;
    }
  }
  return designThemeFromCss(content);
}

type ThemeCandidate = () => { theme: DesignSystemTheme | null; source: string } | null;

/**
 * Token sources of a folder holding a design system the way a project and the
 * library keep one (`DESIGN.md` + `design-system/`), and the pack's own system
 * folders (`tokens.css` beside `DESIGN.md`): `<root>/tokens.css`, the
 * shallowest `tokens.css`, then `tokens.json`, under `design-system/`.
 */
function folderThemeCandidates(root: string): ThemeCandidate[] {
  const filesDir = path.join(root, PROJECT_DESIGN_SYSTEM_DIR);
  const hasFiles = statSync(filesDir, { throwIfNoEntry: false })?.isDirectory() === true;
  return [
    () => ({ theme: themeFromFile(path.join(root, "tokens.css")), source: "tokens.css" }),
    ...(["tokens.css", "tokens.json"] as const).map((name) => () => {
      const file = hasFiles ? shallowestFile(filesDir, name) : null;
      return file
        ? {
            theme: themeFromFile(file),
            source: path.relative(root, file).split(path.sep).join("/")
          }
        : null;
    })
  ];
}

function firstTheme(candidates: readonly ThemeCandidate[]): ProjectDesignSystemTheme | null {
  for (const candidate of candidates) {
    const found = candidate();
    if (found?.theme) return { ...found.theme, source: found.source };
  }
  return null;
}

/**
 * The theme of a design-system folder outside any project — a pack system or
 * a library entry (the Design tab's specimen cards), or null. Last resort:
 * custom properties written in its `DESIGN.md`.
 */
export function readDesignSystemFolderTheme(root: string): ProjectDesignSystemTheme | null {
  return firstTheme([
    ...folderThemeCandidates(root),
    () => {
      const design = readSmallFile(path.join(root, PROJECT_DESIGN_SYSTEM_FILE));
      return design
        ? { theme: designThemeFromCss(design), source: PROJECT_DESIGN_SYSTEM_FILE }
        : null;
    }
  ]);
}

/**
 * The theme of the design project (or chat project with a system) a
 * workspace root belongs to, or null — outside both, without a `DESIGN.md`, or when no token source
 * names a role. Sources, first match wins: the project folder's token files
 * (`folderThemeCandidates`), the pack system's `tokens.css` while `DESIGN.md`
 * is still that system's unchanged copy, then custom properties written in
 * `DESIGN.md` itself.
 */
export function readProjectDesignSystemTheme(
  workspaceRoot: string,
  packDir: string | null = resolveDesignPackDir()
): ProjectDesignSystemTheme | null {
  if (!designSystemApplies(workspaceRoot)) return null;
  const projectRoot = chatProjectRootOf(workspaceRoot);
  const design = readSmallFile(path.join(projectRoot, PROJECT_DESIGN_SYSTEM_FILE));
  if (design === null || !design.trim()) return null;
  return firstTheme([
    ...folderThemeCandidates(projectRoot),
    () => {
      const id = readDesignProjectFact(workspaceRoot)?.designSystem;
      if (!id || !packDir || readDesignPackSystemMarkdown(id, packDir) !== design) return null;
      return {
        theme: themeFromFile(path.join(packDir, "design-systems", id, "tokens.css")),
        source: `pack:${id}`
      };
    },
    () => ({ theme: designThemeFromCss(design), source: PROJECT_DESIGN_SYSTEM_FILE })
  ]);
}
