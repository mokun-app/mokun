/**
 * Resolve paths inside installed skill packages for agent file tools.
 */

import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { escapeRegExp } from "../utils/literal-string.js";
import { readSkillFileContent } from "./skill-files.js";
import { isPathInsideRoot, resolveRealPathInsideSkill } from "./skill-package-links.js";
import { describeUnresolvedSkillKey, resolveSkillKey } from "./skill-lookup.js";
import { describeSkillPathMiss } from "./skill-path-suggest.js";
import { defaultAgentSkillReadMaxBytes } from "./skill-progressive-disclosure.js";
import {
  getHomeDir,
  getSkillStateDir,
  HARNESS_SKILL_INSTALL_PREFIXES
} from "../utils/skill-paths.js";
import { rewriteForeignMcpToolNames } from "./skill-tool-vocabulary.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { trimTrailing } from "../utils/char-trim.js";

export interface SkillPathLookup {
  id: string;
  /** Display name — models often pass it as `skill_id`. */
  name?: string | undefined;
  /** Ids earlier Mokun versions derived (lowercased display name). */
  legacyIds?: string[] | undefined;
  sourceDir: string;
  /** Where the skill was discovered — project skills get their own state dir. */
  source?: string | undefined;
  /** Claude plugin install root for plugin skills; standalone skills have none. */
  pluginRoot?: string | undefined;
}

function isSafeSkillPathId(id: string): boolean {
  return /^[a-zA-Z0-9._-]+$/.test(id);
}

function harnessInstallSpellings(skillId: string, workspaceRoot?: string): string[] {
  const rels = HARNESS_SKILL_INSTALL_PREFIXES.map((prefix) => `${prefix}/${skillId}`);
  const dotted = rels.map((rel) => `./${rel}`);
  const abs =
    workspaceRoot && workspaceRoot.trim()
      ? rels.map((rel) => `${trimTrailing(workspaceRoot.replace(/\\/g, "/"), "/")}/${rel}`)
      : [];
  return [...abs, ...dotted, ...rels].sort((a, b) => b.length - a.length);
}

/**
 * Rewrite other-harness project-local install paths onto the real package root.
 *
 * Imported SKILL.md files instruct `node .agents/skills/<id>/scripts/…` from the
 * workspace cwd. Mokun often installs globally (`~/.config/mokun/skills/<id>`),
 * so that relative path 404s. This is a path rewrite, not a cwd change: scripts
 * that read the project via `process.cwd()` must keep the workspace as cwd.
 */
export function rewriteHarnessSkillInstallPaths(
  text: string,
  skills: SkillPathLookup[],
  options?: {
    workspaceRoot?: string;
    destForSkill?: (skill: SkillPathLookup) => string;
  }
): string {
  if (!text || skills.length === 0) return text;
  let out = text;
  const workspaceRoot = options?.workspaceRoot;
  for (const skill of skills) {
    const id = skill.id.trim();
    if (!isSafeSkillPathId(id)) continue;
    const dest = trimTrailing(options?.destForSkill?.(skill) ?? skill.sourceDir, "/\\");
    if (!dest) continue;
    // One pass over every spelling (longest first) so a replaced path is never
    // rescanned, and never inside a longer path: `<root>/.claude/skills/<id>`
    // (e.g. an expanded `${CLAUDE_SKILL_DIR}`) or `~/.claude/skills/<id>` must
    // not have its `.claude/skills/<id>` tail rewritten a second time.
    const alternation = harnessInstallSpellings(id, workspaceRoot).map(escapeRegExp).join("|");
    const re = new RegExp(`(?<![\\w.\\-/])(?:${alternation})(?=/|$|["'\\s])`, "g");
    out = out.replace(re, () => dest);
  }
  return out;
}

/**
 * Substitute the path placeholders Claude Code expands in skill markdown
 * before the model ever sees it.
 *
 * Exporting the matching shell variables is not enough: the model also passes
 * these paths to `workspace_read` / `workspace_ls`, where nothing expands them
 * and the literal `${CLAUDE_SKILL_DIR}/scripts/x.py` is simply a missing file.
 * Substituting in the text makes an imported skill address real Mokun paths.
 */
export function substituteSkillPathPlaceholders(
  text: string,
  paths: {
    skillDir: string;
    projectDir: string;
    skillId?: string;
    source?: string | undefined;
    pluginRoot?: string | undefined;
  }
): string {
  if (!text) return text;
  const replacements: Array<[string, string]> = [
    ["CLAUDE_SKILL_DIR", paths.skillDir],
    // Plugin-packaged skills use the plugin install root; standalone installs
    // have no level above the package, so the skill directory is the honest answer.
    ["CLAUDE_PLUGIN_ROOT", paths.pluginRoot || paths.skillDir],
    // Claude's persistent per-plugin data dir ↔ Mokun's per-skill state dir.
    [
      "CLAUDE_PLUGIN_DATA",
      paths.skillId
        ? getSkillStateDir(paths.skillId, { source: paths.source, sourceDir: paths.skillDir })
        : ""
    ],
    ["CLAUDE_PROJECT_DIR", paths.projectDir]
  ];
  let out = text;
  for (const [name, value] of replacements) {
    if (!value) continue;
    out = out.split(`\${${name}}`).join(value).split(`$${name}`).join(value);
  }
  if (paths.skillId) {
    out = rewriteHarnessSkillInstallPaths(out, [{ id: paths.skillId, sourceDir: paths.skillDir }], {
      ...(paths.projectDir ? { workspaceRoot: paths.projectDir } : {})
    });
  }
  return out;
}

/** Normalize a skill-relative path from SKILL.md links or tool args. */
export function normalizeSkillRelativePath(relativePath: string): string {
  const trimmed = relativePath.trim().replace(/^\.\//, "");
  if (!trimmed || trimmed.split(/[\\/]/).includes("..")) {
    throw new Error("Invalid skill-relative path");
  }
  return trimmed.split(path.sep).join("/");
}

/**
 * Where a skill-file path is read from: a relative path lives in the package;
 * an absolute one (an expanded `${CLAUDE_PLUGIN_ROOT}/…`) reads from the plugin
 * install root when it lies outside the package but inside that root. Either
 * way the realpath containment is the boundary's.
 */
function locateSkillPath(skill: SkillPathLookup, rel: string): { root: string; rel: string } {
  const own = { root: skill.sourceDir, rel };
  if (!skill.pluginRoot || !path.isAbsolute(rel)) return own;
  const target = path.resolve(rel);
  if (isPathInsideRoot(path.resolve(skill.sourceDir), target)) return own;
  const pluginRoot = path.resolve(skill.pluginRoot);
  return isPathInsideRoot(pluginRoot, target)
    ? { root: pluginRoot, rel: path.relative(pluginRoot, target) }
    : own;
}

/**
 * Folders a readable skill grants read access to: its package and its plugin
 * install root. A root that holds the home folder (a SKILL.md dropped in `~`)
 * would grant the whole account, so it grants nothing.
 */
export function skillGrantRoots(skills: readonly SkillPathLookup[]): string[] {
  const home = getHomeDir();
  const roots = skills.flatMap((skill) => [skill.sourceDir, skill.pluginRoot ?? ""]);
  return [...new Set(roots.filter(Boolean).map((root) => path.resolve(root)))].filter(
    (root) => !home || !isPathInsideRoot(root, path.resolve(home))
  );
}

/**
 * Which active skill a `skill_id` argument names — the same resolver as
 * `load_skill` (id, legacy id, display name, bare plugin name, loose spelling),
 * restricted to active skills. Throws with the candidate ids when ambiguous.
 */
export function resolveActiveSkillPath(
  skillId: string,
  activeSkills: readonly SkillPathLookup[]
): SkillPathLookup {
  const entries = activeSkills.map((skill) => ({ ...skill, name: skill.name ?? skill.id }));
  const { match, candidates } = resolveSkillKey(entries, skillId, { matchName: true, loose: true });
  if (match) return activeSkills[entries.indexOf(match)]!;
  if (candidates.length > 0) {
    throw new Error(describeUnresolvedSkillKey(skillId, candidates, "read_skill_file"));
  }
  const active = activeSkills.map((s) => s.id).join(", ");
  throw new Error(`Skill not found or not active: ${skillId}. Active skills: ${active || "none"}.`);
}

function sameFileBytes(a: string, b: string): boolean {
  const left = statSync(a);
  const right = statSync(b);
  return left.isFile() && right.isFile() && left.size === right.size
    ? readFileSync(a).equals(readFileSync(b))
    : false;
}

/**
 * The active skill a read without `skill_id` means: the one package that holds
 * the path. Several packages holding byte-identical copies (the shared
 * references every skill carries) are one file; different files under the same
 * path are ambiguous and named.
 */
export function resolveActiveSkillForPath(
  relativePath: string,
  activeSkills: readonly SkillPathLookup[]
): SkillPathLookup {
  const rel = normalizeSkillRelativePath(relativePath);
  const holders = activeSkills.flatMap((skill) => {
    try {
      const at = locateSkillPath(skill, rel);
      return [{ skill, abs: resolveRealPathInsideSkill(at.root, at.rel) }];
    } catch (error) {
      noteSuppressedError("skill-path-resolve.resolveActiveSkillForPath", error, "probe");
      return [];
    }
  });
  const first = holders[0];
  if (!first) {
    throw new Error(describeSkillPathMiss(activeSkills, rel));
  }
  if (holders.every((holder) => holder === first || sameFileBytes(first.abs, holder.abs))) {
    return first.skill;
  }
  throw new Error(
    `Several active skills have a different ${rel} — pass skill_id (one of: ${holders
      .map((holder) => holder.skill.id)
      .join(", ")}) along with path.`
  );
}

/** Read a file from an active skill package by skill key + relative path. */
export function readActiveSkillFile(
  skillId: string,
  relativePath: string,
  activeSkills: SkillPathLookup[],
  options?: { offsetBytes?: number; maxBytes?: number; projectDir?: string }
): string {
  const skill = resolveActiveSkillPath(skillId, activeSkills);
  const rel = normalizeSkillRelativePath(relativePath);
  const at = locateSkillPath(skill, rel);
  const maxBytes = options?.maxBytes ?? defaultAgentSkillReadMaxBytes(rel);
  const file = readSkillFileContent(at.root, at.rel, {
    ...(options?.offsetBytes !== undefined ? { offsetBytes: options.offsetBytes } : {}),
    ...(maxBytes !== undefined ? { maxBytes } : {})
  });
  if (file.isBinary || file.content === null) {
    throw new Error(`Skill file is binary or unreadable: ${rel}`);
  }
  // Same rewrite as injection: reference files also hardcode `.agents/skills/<id>`
  // and Copilot/Claude-plugin MCP spellings.
  const body = rewriteForeignMcpToolNames(
    substituteSkillPathPlaceholders(file.content, {
      skillDir: skill.sourceDir,
      projectDir: options?.projectDir ?? "",
      skillId: skill.id,
      source: skill.source,
      pluginRoot: skill.pluginRoot
    })
  );
  const header =
    options?.offsetBytes && options.offsetBytes > 0
      ? `[skill file ${rel} — bytes ${options.offsetBytes}–${options.offsetBytes + (file.content?.length ?? 0)} of ${file.size}]\n`
      : "";
  if (file.truncated) {
    const nextOffset = (options?.offsetBytes ?? 0) + Buffer.byteLength(file.content, "utf8");
    return (
      header +
      body +
      `\n\n[truncated — ${file.size} bytes total. Call read_skill_file again with offset_bytes=${nextOffset} to continue. To start from this file instead of reading it, copy it with read_skill_file path + \`to\`.]`
    );
  }
  return header + body;
}
