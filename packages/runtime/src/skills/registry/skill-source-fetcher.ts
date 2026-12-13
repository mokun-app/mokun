import { cpSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { findSkillRoot, findSkillRoots } from "../skill-package-source.js";
import { fetchGitHubRepo, type GitRunner } from "./github-repo-fetch.js";

function copyDirectoryContents(sourceDir: string, destDir: string): void {
  mkdirSync(destDir, { recursive: true });
  for (const entry of readdirSync(sourceDir)) {
    if (entry.startsWith(".")) continue;
    const from = path.join(sourceDir, entry);
    const to = path.join(destDir, entry);
    // verbatimSymlinks: keep repo-relative links as written; the installer
    // refuses any that leave the skill, instead of links re-pointed at the clone.
    cpSync(from, to, { recursive: true, verbatimSymlinks: true });
  }
}

/** Bounded search for skill roots (directories that contain SKILL.md). */
export function findSkillMdDirectories(root: string, maxDepth = 5): string[] {
  return findSkillRoots(root, maxDepth);
}

/**
 * When Smithery points at a whole repo (no tree subpath), pick the skill root.
 * Prefers a single `skills/<name>/` hit; fails clearly if several skills exist.
 */
export function resolveSkillRootFromRepo(cloneDir: string): string {
  const roots = findSkillMdDirectories(cloneDir);
  if (roots.length === 0) {
    throw new Error("No SKILL.md found in repository");
  }
  if (roots.length === 1) return roots[0]!;

  const skillsSep = `${path.sep}skills${path.sep}`;
  const underSkills = roots.filter((root) => root.includes(skillsSep));
  if (underSkills.length === 1) return underSkills[0]!;

  throw new Error(
    `Multiple skills found in repository (${roots.length}). ` +
      `Open the skill on Smithery and use a git URL that points at a specific skill folder.`
  );
}

/**
 * Fetch a skill package from a GitHub URL (Smithery `gitUrl`, a pasted tree
 * URL) into a temp directory through the one GitHub fetcher
 * (`github-repo-fetch.ts`: ref/dir disambiguation, shallow clone).
 * Returns the directory containing SKILL.md.
 */
export async function fetchSkillFromGitUrl(
  gitUrl: string,
  options: { git?: GitRunner } = {}
): Promise<{
  skillRoot: string;
  cleanupDir: string;
}> {
  const fetched = await fetchGitHubRepo(gitUrl, {
    tempPrefix: "mokun-registry-skill-",
    ...(options.git ? { git: options.git } : {})
  });
  const { cleanupDir, cloneDir } = fetched;
  try {
    const sourcePath = fetched.dir ? fetched.sourceDir : resolveSkillRootFromRepo(cloneDir);
    if (!statSync(sourcePath).isDirectory()) {
      throw new Error(
        `Skill source path is not a directory: ${fetched.dir || path.relative(cloneDir, sourcePath)}`
      );
    }
    const packageDir = path.join(cleanupDir, "package");
    copyDirectoryContents(sourcePath, packageDir);
    return { skillRoot: findSkillRoot(packageDir), cleanupDir };
  } catch (error) {
    rmSync(cleanupDir, { recursive: true, force: true });
    throw error;
  }
}
