import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { parseFrontmatterDocument } from "../frontmatter-parser.js";
import { findSkillRoot, findSkillRoots } from "../skill-package-source.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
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

/** A skill id as a registry derives it from a name: lowercase ASCII letters, digits and hyphens. */
export function registrySkillSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function frontmatterName(skillRoot: string): string {
  try {
    const name = parseFrontmatterDocument(readFileSync(path.join(skillRoot, "SKILL.md"), "utf-8"))
      .data["name"];
    return typeof name === "string" ? name : "";
  } catch (error) {
    noteSuppressedError("skill-source-fetcher.frontmatterName", error, "probe");
    return "";
  }
}

function namesSkill(skillRoot: string, skillSlug: string): boolean {
  const wanted = registrySkillSlug(skillSlug);
  return [path.basename(skillRoot), frontmatterName(skillRoot)].some(
    (name) => name && registrySkillSlug(name) === wanted
  );
}

function shallowest(roots: readonly string[]): string {
  return [...roots].sort((a, b) => a.split(path.sep).length - b.split(path.sep).length)[0]!;
}

/**
 * The skill root of a cloned repository. With `skillSlug` (a registry's id of
 * one skill) the root whose folder or frontmatter name carries that id wins;
 * without it a single `skills/<name>/` hit does, and several skills fail clearly.
 */
export function resolveSkillRootFromRepo(cloneDir: string, skillSlug?: string): string {
  const roots = findSkillMdDirectories(cloneDir);
  if (roots.length === 0) {
    throw new Error("No SKILL.md found in repository");
  }
  if (skillSlug) {
    const named = roots.filter((root) => namesSkill(root, skillSlug));
    if (named.length > 0) return shallowest(named);
    if (roots.length === 1) return roots[0]!;
    throw new Error(`Skill "${skillSlug}" not found in repository`);
  }
  if (roots.length === 1) return roots[0]!;

  const skillsSep = `${path.sep}skills${path.sep}`;
  const underSkills = roots.filter((root) => root.includes(skillsSep));
  if (underSkills.length === 1) return underSkills[0]!;

  throw new Error(
    `Multiple skills found in repository (${roots.length}). ` +
      `Use a git URL that points at a specific skill folder.`
  );
}

/**
 * Fetch a skill package from a GitHub URL (a registry source, a pasted tree
 * URL) into a temp directory through the one GitHub fetcher
 * (`github-repo-fetch.ts`: ref/dir disambiguation, shallow clone).
 * `skillSlug` picks one skill of a repository that holds several.
 * Returns the directory containing SKILL.md.
 */
export async function fetchSkillFromGitUrl(
  gitUrl: string,
  options: { git?: GitRunner; skillSlug?: string } = {}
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
    const sourcePath = fetched.dir
      ? fetched.sourceDir
      : resolveSkillRootFromRepo(cloneDir, options.skillSlug);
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
