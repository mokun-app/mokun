/**
 * What a `read_skill_file` miss tells the model: the skill-relative path it
 * asked for plus the closest paths that exist. Suggestions only — the tool
 * never reads a different file than the one named. Every failure of a
 * skill-package lookup goes through `skillPathFailureMessage`, so a host path
 * never reaches the model.
 */

import { realpathSync, statSync } from "node:fs";
import path from "node:path";
import { buildSkillFileTree, type SkillFileNode } from "./skill-files.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { resolveRealPathInsideSkill } from "./skill-package-links.js";

export interface SkillPathHolder {
  id: string;
  sourceDir: string;
}

/** @provenance cap — closest paths named in one error; more drowns the answer. */
const MAX_PATH_SUGGESTIONS = 6;
/** @provenance cap — entries listed for a folder or a deepest existing directory. */
const MAX_DIRECTORY_ENTRIES = 24;
/** @provenance cap — package entries inspected per skill on a miss. */
const MAX_PACKAGE_ENTRIES = 5000;

interface PackageEntry {
  skill: SkillPathHolder;
  /** `/`-separated, relative to the package root. */
  rel: string;
  isDirectory: boolean;
}

function flatten(skill: SkillPathHolder, nodes: SkillFileNode[], out: PackageEntry[]): void {
  for (const node of nodes) {
    if (out.length >= MAX_PACKAGE_ENTRIES) return;
    out.push({ skill, rel: node.relativePath, isDirectory: node.isDirectory });
    if (node.children) flatten(skill, node.children, out);
  }
}

function packageEntries(skills: readonly SkillPathHolder[]): PackageEntry[] {
  const out: PackageEntry[] = [];
  for (const skill of skills) flatten(skill, buildSkillFileTree(skill.sourceDir), out);
  return out;
}

function lastSegment(rel: string): string {
  return rel.slice(rel.lastIndexOf("/") + 1);
}

function parentOf(rel: string): string {
  const cut = rel.lastIndexOf("/");
  return cut < 0 ? "" : rel.slice(0, cut);
}

/** Asked-path segments that also occur in the candidate: `a/GUIDE.md` favours `templates/a/GUIDE.md`. */
function sharedSegments(asked: readonly string[], candidate: string): number {
  const have = new Set(candidate.toLowerCase().split("/"));
  return asked.filter((segment) => have.has(segment.toLowerCase())).length;
}

function byRankThenPath(
  a: { entry: PackageEntry; rank: number },
  b: { entry: PackageEntry; rank: number }
): number {
  return b.rank - a.rank || a.entry.rel.localeCompare(b.entry.rel);
}

/**
 * Closest existing entries to a missing `rel`, best first: the same path under
 * more directory levels (`templates/<asked>`), then the same name elsewhere in
 * the package, then the entries of the deepest directory of `rel` that exists.
 */
function closestEntries(
  entries: readonly PackageEntry[],
  rel: string
): { entries: PackageEntry[]; cap: number } {
  const lowered = rel.toLowerCase();
  const segments = rel.split("/");
  const name = lastSegment(lowered);
  const deeper = entries
    .filter((entry) => entry.rel.toLowerCase().endsWith(`/${lowered}`))
    .sort(
      (a, b) => a.rel.split("/").length - b.rel.split("/").length || a.rel.localeCompare(b.rel)
    );
  const sameName = entries
    .filter((entry) => lastSegment(entry.rel.toLowerCase()) === name)
    .map((entry) => ({ entry, rank: sharedSegments(segments, entry.rel) }))
    .sort(byRankThenPath)
    .map((scored) => scored.entry);
  const picked = [
    ...new Map([...deeper, ...sameName].map((e) => [`${e.skill.id}:${e.rel}`, e])).values()
  ];
  const room = picked.slice(0, MAX_PATH_SUGGESTIONS);
  if (room.length >= MAX_PATH_SUGGESTIONS) return { entries: room, cap: MAX_PATH_SUGGESTIONS };

  // The deepest existing directory of the asked path lists what it does hold.
  const dirs = new Set(entries.filter((e) => e.isDirectory).map((e) => `${e.skill.id}:${e.rel}`));
  const skills = [...new Set(entries.map((e) => e.skill.id))];
  const siblings: PackageEntry[] = [];
  for (let dir = parentOf(rel); ; dir = parentOf(dir)) {
    const holders = dir === "" ? skills : skills.filter((id) => dirs.has(`${id}:${dir}`));
    if (holders.length > 0) {
      for (const entry of entries) {
        if (holders.includes(entry.skill.id) && parentOf(entry.rel) === dir) siblings.push(entry);
      }
      break;
    }
  }
  const taken = new Set(room.map((e) => `${e.skill.id}:${e.rel}`));
  const extension = path.extname(rel).toLowerCase();
  const fill = siblings
    .filter((e) => !taken.has(`${e.skill.id}:${e.rel}`))
    .sort(
      (a, b) =>
        Number(path.extname(b.rel).toLowerCase() === extension) -
          Number(path.extname(a.rel).toLowerCase() === extension) || a.rel.localeCompare(b.rel)
    );
  const cap = room.length === 0 ? MAX_DIRECTORY_ENTRIES : MAX_PATH_SUGGESTIONS;
  return { entries: [...room, ...fill], cap };
}

function spell(entry: PackageEntry, skills: readonly SkillPathHolder[]): string {
  const label = entry.isDirectory ? `${entry.rel}/` : entry.rel;
  return skills.length > 1 ? `${label} (skill_id ${entry.skill.id})` : label;
}

function scope(skills: readonly SkillPathHolder[]): string {
  return skills.length === 1 ? `Skill ${skills[0]!.id}` : "No active skill";
}

/** The folder `rel` names in one of the skills, or null. */
function folderEntries(skills: readonly SkillPathHolder[], rel: string): PackageEntry[] | null {
  for (const skill of skills) {
    try {
      const real = resolveRealPathInsideSkill(skill.sourceDir, rel);
      if (!statSync(real).isDirectory()) continue;
    } catch (error) {
      noteSuppressedError("skill-path-suggest.folder", error, "probe");
      continue;
    }
    const entries = packageEntries([skill]);
    return entries.filter((entry) => parentOf(entry.rel) === rel);
  }
  return null;
}

function listed(
  entries: readonly PackageEntry[],
  skills: readonly SkillPathHolder[],
  cap = MAX_DIRECTORY_ENTRIES
): string {
  const shown = entries.slice(0, cap).map((e) => spell(e, skills));
  const more = entries.length - shown.length;
  return shown.join(", ") + (more > 0 ? `, and ${more} more` : "");
}

/** Error text for a skill-relative path that holds no file in any of `skills`. */
export function describeSkillPathMiss(skills: readonly SkillPathHolder[], rel: string): string {
  const head =
    skills.length === 1
      ? `${scope(skills)} has no file ${rel}.`
      : `No active skill has ${rel}. Active skills: ${skills.map((s) => s.id).join(", ") || "none"}.`;
  const { entries, cap } = closestEntries(packageEntries(skills), rel);
  const base = `${head} Paths are relative to the skill folder.`;
  return entries.length === 0 ? base : `${base} Did you mean: ${listed(entries, skills, cap)}?`;
}

/** Error text for a read that named a folder. */
function describeSkillFolder(
  skills: readonly SkillPathHolder[],
  rel: string,
  inside: readonly PackageEntry[]
): string {
  const files = inside.length === 0 ? "nothing" : listed(inside, skills);
  return `${rel} is a folder in the skill, not a file. It holds: ${files}. Read one of those, or pass \`to\` to copy the folder.`;
}

function hostDirs(sourceDir: string): string[] {
  const dirs = new Set([sourceDir, path.resolve(sourceDir)]);
  try {
    dirs.add(realpathSync(sourceDir));
  } catch (error) {
    noteSuppressedError("skill-path-suggest.realpath", error, "probe");
  }
  return [...dirs].sort((a, b) => b.length - a.length);
}

function errorCode(error: unknown): string | undefined {
  return error instanceof Error && "code" in error && typeof error.code === "string"
    ? error.code
    : undefined;
}

/** A path that climbs out of the package or is absolute names no skill file. */
function isSkillRelative(rel: string): boolean {
  return !path.isAbsolute(rel) && !rel.split(/[\\/]/).includes("..");
}

function isOutsidePackageRefusal(error: unknown): boolean {
  const text = unknownErrorMessage(error);
  return text === "Invalid skill-relative path" || text === "Path escapes skill directory";
}

/** The path is not in a skill package: the workspace reader is the right tool. */
function describeOutsideSkillPath(rel: string): string {
  return (
    `\`${rel}\` is outside the skill package; read_skill_file only reads files inside it. ` +
    `Read it with workspace_read and the same path (project and design-system files are workspace files).`
  );
}

/**
 * The one mapping from a failed skill-package lookup (a read, a copy source)
 * to model-facing text in skill-relative wording: a missing path names what
 * was asked and what is close, a folder lists its entries, and any other
 * message has the package's host directory removed.
 */
export function skillPathFailureMessage(
  error: unknown,
  rel: string,
  skills: readonly SkillPathHolder[]
): string {
  const code = errorCode(error);
  if (isOutsidePackageRefusal(error) && !isSkillRelative(rel)) return describeOutsideSkillPath(rel);
  if (code === "ENOENT" || code === "ENOTDIR") return describeSkillPathMiss(skills, rel);
  const text = unknownErrorMessage(error);
  if (text === "Not a file") {
    const inside = folderEntries(skills, rel);
    if (inside) return describeSkillFolder(skills, rel, inside);
  }
  let out = text;
  for (const skill of skills) {
    for (const dir of hostDirs(skill.sourceDir)) {
      out = out.split(`${dir}${path.sep}`).join("").split(dir).join(`<${skill.id}>`);
    }
  }
  return out;
}
