/**
 * Per-chat skill deliverable folder — separate from Mokun `artifacts/` and from
 * the read-only installed skill package (Claude-skill `tmp/` compat).
 */

import fs from "node:fs";
import path from "node:path";

import { pathGlobMatches } from "../tools/approval/permission-path-match.js";
import { skillOutputRootOf } from "../workspace/chat-session-layout.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export const SKILL_OUTPUT_DIR = "skill_output";
export const SKILL_OUTPUT_TMP_DIR = "skill_output/tmp";

export function normalizeSkillRelPath(relPath: string): string {
  return relPath.replace(/\\/g, "/").replace(/^\.\//, "");
}

export function skillOutputRelPath(...segments: string[]): string {
  const joined = [SKILL_OUTPUT_DIR, ...segments].join("/").replace(/\/+/g, "/");
  return joined;
}

/** `skill_output/` under the workspace root (the chat session root in chat mode). */
export function resolveSkillOutputRoot(workspaceRoot: string): string {
  return skillOutputRootOf(workspaceRoot);
}

/** Create `skill_output/` and `skill_output/tmp/` if missing. */
export function ensureSkillOutputDirs(workspaceRoot: string): { root: string; tmp: string } {
  const root = resolveSkillOutputRoot(workspaceRoot);
  const tmp = path.join(root, "tmp");
  fs.mkdirSync(tmp, { recursive: true });
  return { root, tmp };
}

export function isSkillOutputPath(relPath: string): boolean {
  const norm = normalizeSkillRelPath(relPath);
  return norm === SKILL_OUTPUT_DIR || norm.startsWith(`${SKILL_OUTPUT_DIR}/`);
}

/**
 * A skill's working copy rather than its deliverable: scratch under `tmp/`,
 * dot files, and whatever the active skills declared in `intermediate_files`
 * (globs; one without a slash matches the file name at any depth). Clients read
 * `writtenFiles`, which already leaves them out.
 */
export function isSkillIntermediateFile(
  filePath: string,
  declaredGlobs: readonly string[] = []
): boolean {
  const norm = filePath.replace(/\\/g, "/");
  const lower = norm.toLowerCase();
  const name = lower.slice(lower.lastIndexOf("/") + 1);
  if (lower.includes("/tmp/") || lower.endsWith("/tmp") || lower.startsWith("tmp/")) return true;
  if (name.startsWith(".")) return true;
  return declaredGlobs.some((glob) =>
    pathGlobMatches(glob.includes("/") ? glob : `**/${glob}`, norm.replace(/^\.\//, ""), false)
  );
}

export function isPathUnderSkillPackage(
  relOrAbsPath: string,
  activeSkillRoots: string[],
  workspaceRoot?: string
): boolean {
  const trimmed = relOrAbsPath.trim();
  if (!trimmed || activeSkillRoots.length === 0) return false;

  const abs = path.isAbsolute(trimmed)
    ? path.normalize(trimmed)
    : workspaceRoot
      ? path.normalize(path.join(workspaceRoot, trimmed))
      : null;

  if (abs) {
    for (const root of activeSkillRoots) {
      const rootNorm = path.normalize(root);
      if (abs === rootNorm || abs.startsWith(rootNorm + path.sep)) return true;
    }
  }

  const norm = normalizeSkillRelPath(trimmed);
  if (!workspaceRoot) return false;
  for (const root of activeSkillRoots) {
    const relToWs = path.relative(workspaceRoot, root).replace(/\\/g, "/");
    if (relToWs.startsWith("..") || relToWs === "") continue;
    if (norm === relToWs || norm.startsWith(`${relToWs}/`)) return true;
  }
  return false;
}

export function listSkillOutputFiles(workspaceRoot: string): string[] {
  const root = resolveSkillOutputRoot(workspaceRoot);
  if (!fs.existsSync(root)) return [];

  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) files.push(full);
    }
  };
  try {
    walk(root);
  } catch (error) {
    noteSuppressedError("skill-output-paths.listSkillOutputFiles", error, "probe");
    return [];
  }
  return files.sort((a, b) => a.localeCompare(b));
}

export function skillOutputHasFiles(workspaceRoot: string): boolean {
  return listSkillOutputFiles(workspaceRoot).length > 0;
}

export function buildSkillOutputWriteHint(_workspaceRoot?: string): string {
  const rel = skillOutputRelPath("<file>");
  const tmp = SKILL_OUTPUT_TMP_DIR;
  return (
    `Write skill deliverables under \`${rel}\` (the source path SKILL.md names) — not under \`artifacts/\` or the installed skill package. ` +
    `Use \`${tmp}/\` for scratch copies from the skill package (Claude-skill compat). ` +
    "The skill package is read-only; read files with `read_skill_file`."
  );
}
