/**
 * Install Claude-style skill packages (.skill / .zip / folder / SKILL.md).
 *
 * One package may carry several skills (plugin layout); every skill root is
 * validated before anything is copied, and a package whose symlinks point
 * outside a skill is refused as a whole.
 */

import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync
} from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import path from "node:path";
import { parseFrontmatter } from "./frontmatter-parser.js";
import { deriveSkillIdentity, normalizeSkillIdSegment } from "./skill-identity.js";
import { scanSkillPackageSymlinks } from "./skill-package-links.js";
import {
  extractSkillArchive,
  findSkillRoots,
  INSTALL_STAGING_PREFIX
} from "./skill-package-source.js";
import { resolveSkillMode, skillSurfacesOverlap } from "./skill-surface.js";
import { getGlobalSkillDiscoveryDirs, PROJECT_SKILL_REL_DIRS } from "./skill-paths.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { makeHostStagingDirSync } from "../platform/host-staging.js";

export { findSkillRoot, findSkillRoots } from "./skill-package-source.js";
export { normalizeSkillDirName } from "./skill-identity.js";

export interface InstalledSkillSummary {
  skillId: string;
  skillName: string;
  installPath: string;
}

export interface SkillInstallResult {
  success: boolean;
  /** First installed skill (kept for single-skill callers). */
  skillId?: string;
  skillName?: string;
  installPath?: string;
  scope?: "global" | "project";
  /** Every skill this install wrote, first one included. */
  installedSkills?: InstalledSkillSummary[];
  /** Skill roots in a multi-skill package that were not installed, with why. */
  skippedSkills?: Array<{ path: string; error: string }>;
  /**
   * Installed skills whose id an already-discovered skill (another folder, an
   * overlapping chat/code surface) also claims — discovery keeps only one of
   * them, by precedence. Additive warning; the install itself succeeded.
   */
  idCollisions?: SkillIdCollision[];
  error?: string;
}

export interface SkillIdCollision {
  skillId: string;
  installPath: string;
  /** Package root of the discovered skill that already owns the id. */
  existingPath: string;
}

/** A discovered skill as the collision check needs it (`SkillService.listDiscoveredIdentities`). */
export interface ExistingSkillIdentity {
  id: string;
  sourceDir: string;
  mode: string | undefined;
}

export interface SkillDeleteResult {
  success: boolean;
  error?: string;
}

function realPathOrResolved(target: string): string {
  try {
    return realpathSync(target);
  } catch (error) {
    noteSuppressedError("skill-installer.realpath", error, "probe");
    return path.resolve(target);
  }
}

/** Strictly inside one of the roots skills are discovered from — never a root itself. */
function isInsideSkillRoot(folder: string, workspaceRoot: string | undefined): boolean {
  const roots = [
    ...getGlobalSkillDiscoveryDirs(),
    ...(workspaceRoot ? PROJECT_SKILL_REL_DIRS.map((rel) => path.join(workspaceRoot, rel)) : [])
  ];
  return roots.some((root) => {
    const rel = path.relative(realPathOrResolved(root), folder);
    return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
  });
}

/**
 * Delete an installed skill directory. Guarded so we only ever remove a real
 * skill folder (must contain SKILL.md) that lives under a skill discovery root:
 * a skill folder that is a whole repository elsewhere is never removed.
 */
export function deleteSkillPackage(options: {
  sourceDir: string;
  workspaceRoot?: string;
}): Promise<SkillDeleteResult> {
  return Promise.resolve(removeSkillPackage(options));
}

function removeSkillPackage(options: {
  sourceDir: string;
  workspaceRoot?: string;
}): SkillDeleteResult {
  const resolved = path.resolve(options.sourceDir);
  if (!existsSync(resolved)) {
    return { success: false, error: "Skill folder no longer exists" };
  }
  if (!existsSync(path.join(resolved, "SKILL.md"))) {
    return { success: false, error: "Refusing to delete: no SKILL.md in folder" };
  }
  if (!isInsideSkillRoot(realPathOrResolved(resolved), options.workspaceRoot)) {
    return { success: false, error: "Refusing to delete: folder is outside the skill folders" };
  }
  try {
    rmSync(resolved, { recursive: true, force: true });
    return { success: true };
  } catch (error) {
    return { success: false, error: unknownErrorMessage(error) };
  }
}

interface SkillInstallPlan extends InstalledSkillSummary {
  skillRoot: string;
  mode: string | undefined;
}

const MISSING_DESCRIPTION_ERROR = "SKILL.md is missing required description frontmatter.";

/** Fail closed: a link out of the skill would survive the copy and be read later. */
function assertNoEscapingSymlinks(skillRoot: string): void {
  const escaping = scanSkillPackageSymlinks(skillRoot).filter((link) => link.escapes);
  if (escaping.length === 0) return;
  const listed = escaping
    .slice(0, 5)
    .map((link) => `${link.relativePath} -> ${link.target}`)
    .join(", ");
  throw new Error(
    `Refusing to install: skill package contains symlinks that point outside the skill (${listed}${escaping.length > 5 ? ", …" : ""}).`
  );
}

function planSkillInstall(skillRoot: string, targetRoot: string): SkillInstallPlan {
  const raw = readFileSync(path.join(skillRoot, "SKILL.md"), "utf-8");
  const { meta } = parseFrontmatter(raw);
  const name = typeof meta["name"] === "string" ? meta["name"] : path.basename(skillRoot);
  const description = typeof meta["description"] === "string" ? meta["description"] : "";
  if (!description.trim()) throw new Error(MISSING_DESCRIPTION_ERROR);
  const installPath = path.join(targetRoot, normalizeSkillIdSegment(name));
  // The id discovery will derive for the installed copy — never a second spelling.
  const { id: skillId } = deriveSkillIdentity({
    frontmatterId: meta["id"],
    frontmatterName: meta["name"],
    skillDir: installPath
  });
  const mode = resolveSkillMode(
    typeof meta["mode"] === "string" ? meta["mode"] : undefined,
    path.join(installPath, "SKILL.md")
  );
  return { skillRoot, skillId, skillName: name, installPath, mode };
}

/** Planned skills whose id a discovered skill elsewhere claims on an overlapping surface. */
function findIdCollisions(
  plans: readonly SkillInstallPlan[],
  existing: readonly ExistingSkillIdentity[]
): SkillIdCollision[] {
  const out: SkillIdCollision[] = [];
  for (const plan of plans) {
    const owner = existing.find(
      (skill) =>
        skill.id === plan.skillId &&
        path.resolve(skill.sourceDir) !== path.resolve(plan.installPath) &&
        skillSurfacesOverlap(skill.mode, plan.mode)
    );
    if (owner) {
      out.push({
        skillId: plan.skillId,
        installPath: plan.installPath,
        existingPath: owner.sourceDir
      });
    }
  }
  return out;
}

/** Install record a registry install writes into the folder; not part of the skill's content. */
export const SKILL_PROVENANCE_FILE = ".mokun-skill-provenance.json";

/** Folder in a skill root that keeps what an install replaced; no walk reads it as skills. */
const REPLACED_DIR = `${INSTALL_STAGING_PREFIX}replaced`;

function treeDigest(root: string): string {
  const hash = createHash("sha256");
  for (const rel of readdirSync(root, { recursive: true, encoding: "utf-8" }).sort()) {
    if (rel === SKILL_PROVENANCE_FILE) continue;
    const full = path.join(root, rel);
    const stat = lstatSync(full);
    hash.update(`${rel}\0`);
    if (stat.isFile()) hash.update(readFileSync(full));
    else if (stat.isSymbolicLink()) hash.update(readlinkSync(full));
  }
  return hash.digest("hex");
}

/** Whether the replaced folder holds anything the new one does not; unreadable counts as yes. */
function differs(previous: string, installed: string): boolean {
  try {
    return treeDigest(previous) !== treeDigest(installed);
  } catch (error) {
    noteSuppressedError("skill-installer.differs", error, "probe");
    return true;
  }
}

const hasInstallRecord = (folder: string): boolean =>
  existsSync(path.join(folder, SKILL_PROVENANCE_FILE));

/**
 * Where a replaced folder goes: the first free name. A folder with an install
 * record may take the place of a kept one that also has it; a folder without
 * one was not installed by Mokun and is never overwritten.
 */
function replacedSlot(dir: string, name: string, recorded: boolean): string {
  for (let n = 1; ; n += 1) {
    // `~` is no skill id character, so a counter cannot meet another skill's name.
    const slot = path.join(dir, n === 1 ? name : `${name}~${n}`);
    if (!lstatSync(slot, { throwIfNoEntry: false })) return slot;
    if (recorded && hasInstallRecord(slot)) return slot;
  }
}

/**
 * A skill folder of the same name may be the user's own work, so one that
 * differs is moved aside instead of deleted. Of the folders Mokun installed
 * only the latest replaced one is kept.
 */
function keepReplaced(previous: string, installPath: string): void {
  const dir = path.join(path.dirname(installPath), REPLACED_DIR);
  mkdirSync(dir, { recursive: true });
  const kept = replacedSlot(dir, path.basename(installPath), hasInstallRecord(previous));
  rmSync(kept, { recursive: true, force: true });
  renameSync(previous, kept);
  console.warn(`[skills] ${installPath} was replaced; the earlier folder is kept at ${kept}`);
}

/**
 * Put `skillRoot` at `installPath` without a moment in which neither the old
 * nor the new copy exists: copy beside the target, swap by rename, and put the
 * old copy back if the swap fails. A failed copy leaves the installed skill
 * as it was. The old copy is kept (`keepReplaced`) unless the new one equals it.
 */
function replaceInstalledSkill(skillRoot: string, installPath: string): void {
  const stamp = randomBytes(4).toString("hex");
  const staged = path.join(path.dirname(installPath), `${INSTALL_STAGING_PREFIX}${stamp}-new`);
  const previous = path.join(path.dirname(installPath), `${INSTALL_STAGING_PREFIX}${stamp}-old`);
  try {
    // verbatimSymlinks: keep in-package relative links relative instead of
    // re-pointing them at the (soon deleted) staging directory.
    cpSync(skillRoot, staged, { recursive: true, verbatimSymlinks: true });
    const hadPrevious = existsSync(installPath);
    if (hadPrevious) renameSync(installPath, previous);
    try {
      renameSync(staged, installPath);
    } catch (error) {
      if (hadPrevious) renameSync(previous, installPath);
      throw error;
    }
    if (hadPrevious && differs(previous, installPath)) keepReplaced(previous, installPath);
    rmSync(previous, { recursive: true, force: true });
  } finally {
    rmSync(staged, { recursive: true, force: true });
  }
}

/** Stage the source (copy a lone SKILL.md, extract an archive) and list its skill roots. */
async function stageSkillRoots(
  resolvedSource: string,
  setCleanup: (dir: string) => void
): Promise<string[] | { error: string }> {
  const sourceStat = statSync(resolvedSource);
  if (sourceStat.isDirectory()) return findSkillRoots(resolvedSource);
  if (!sourceStat.isFile()) return { error: "Skill package must be a file or directory." };

  const ext = path.extname(resolvedSource).toLowerCase();
  if (path.basename(resolvedSource).toLowerCase() === "skill.md") {
    const { meta } = parseFrontmatter(readFileSync(resolvedSource, "utf-8"));
    const name =
      typeof meta["name"] === "string" ? meta["name"] : path.basename(resolvedSource, ext);
    const dir = makeHostStagingDirSync(`mokun-skill-${normalizeSkillIdSegment(name)}-`);
    setCleanup(dir);
    cpSync(resolvedSource, path.join(dir, "SKILL.md"), { dereference: true });
    return [dir];
  }
  if (ext === ".zip" || ext === ".skill") {
    const dir = makeHostStagingDirSync("mokun-skill-extract-");
    setCleanup(dir);
    await extractSkillArchive(resolvedSource, dir);
    return findSkillRoots(dir);
  }
  return { error: "Unsupported file type. Drop a .skill, .zip, skill folder, or SKILL.md." };
}

export async function installSkillPackage(options: {
  sourcePath: string;
  targetRoot: string;
  scope?: "global" | "project";
  /** Already-discovered skills — installed ids they also claim are reported in `idCollisions`. */
  existingSkills?: readonly ExistingSkillIdentity[];
}): Promise<SkillInstallResult> {
  const { sourcePath, targetRoot, scope } = options;
  const resolvedSource = path.resolve(sourcePath);
  if (!existsSync(resolvedSource)) {
    return { success: false, error: `Skill package not found: ${resolvedSource}` };
  }

  const staging: { dir?: string } = {};
  try {
    const staged = await stageSkillRoots(resolvedSource, (dir) => {
      staging.dir = dir;
    });
    if (!Array.isArray(staged)) return { success: false, error: staged.error };
    if (staged.length === 0) throw new Error("No SKILL.md found in skill package");

    const plans: SkillInstallPlan[] = [];
    const skippedSkills: Array<{ path: string; error: string }> = [];
    for (const skillRoot of staged) {
      assertNoEscapingSymlinks(skillRoot);
      try {
        const plan = planSkillInstall(skillRoot, targetRoot);
        if (plans.some((p) => p.installPath === plan.installPath)) {
          throw new Error(`Duplicate skill name "${plan.skillName}" in package.`);
        }
        // Two folders with one explicit `id:` would install fine and then
        // shadow each other at discovery — refuse the later one here.
        if (
          plans.some((p) => p.skillId === plan.skillId && skillSurfacesOverlap(p.mode, plan.mode))
        ) {
          throw new Error(`Duplicate skill id "${plan.skillId}" in package.`);
        }
        plans.push(plan);
      } catch (error) {
        skippedSkills.push({
          path: path.basename(skillRoot),
          error: unknownErrorMessage(error)
        });
      }
    }
    const first = plans[0];
    if (!first) {
      return { success: false, error: skippedSkills[0]?.error ?? MISSING_DESCRIPTION_ERROR };
    }

    const idCollisions = findIdCollisions(plans, options.existingSkills ?? []);
    mkdirSync(targetRoot, { recursive: true });
    for (const plan of plans) replaceInstalledSkill(plan.skillRoot, plan.installPath);

    return {
      success: true,
      skillId: first.skillId,
      skillName: first.skillName,
      installPath: first.installPath,
      ...(scope ? { scope } : {}),
      installedSkills: plans.map(({ skillId, skillName, installPath }) => ({
        skillId,
        skillName,
        installPath
      })),
      ...(skippedSkills.length > 0 ? { skippedSkills } : {}),
      ...(idCollisions.length > 0 ? { idCollisions } : {})
    };
  } catch (error) {
    return {
      success: false,
      error: unknownErrorMessage(error)
    };
  } finally {
    if (staging.dir) {
      try {
        rmSync(staging.dir, { recursive: true, force: true });
      } catch (error) {
        console.warn(
          `[skills] temp cleanup failed for ${staging.dir}: ${unknownErrorMessage(error)}`
        );
      }
    }
  }
}
