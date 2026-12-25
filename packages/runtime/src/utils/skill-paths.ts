/**
 * Shared skill discovery and install locations (Mokun + Claude + Cursor compatible).
 */

import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { getGlobalConfigDirFromEnv } from "@mokun/core";

import { skillNameHash } from "./skill-identity.js";
import { trimEnds } from "./char-trim.js";

/** The file that makes a folder a skill. */
export const SKILL_FILE = "SKILL.md";

/**
 * Who a skill is, for state keying: only the skill's own package location
 * separates a repo skill from a global one that shares its id.
 */
export interface SkillStateScope {
  source?: string | undefined;
  sourceDir?: string | undefined;
}

/** Project-relative directories scanned for SKILL.md. */
export const PROJECT_SKILL_REL_DIRS = [
  ".mokun/skills",
  ".mokun/skills-chat",
  ".mokun/skills-code",
  "skills",
  "skills-chat",
  "skills-code",
  ".agents/skills",
  ".claude/skills",
  ".cursor/skills"
] as const;

/**
 * Project-local install prefixes that imported SKILL.md bodies hardcode
 * (`node .agents/skills/<id>/scripts/…`). Generic `skills/` is omitted — that
 * collides with ordinary workspace folders. Claude plugin skills live under
 * `<installPath>/skills/<name>` and are not a `<prefix>/<id>` spelling.
 */
export const HARNESS_SKILL_INSTALL_PREFIXES = [
  ".agents/skills",
  ".claude/skills",
  ".cursor/skills",
  ".mokun/skills"
] as const;

/**
 * Home-relative directories scanned for SKILL.md.
 *
 * Order is precedence: an id discovered earlier wins over the same id later.
 *
 * Claude Code plugins are deliberately NOT a directory here: `~/.claude/plugins`
 * also holds full marketplace catalog clones. Installed + enabled plugins come
 * from `installed_plugins.json` (`claude-plugin-skills.ts`) and are discovered
 * after these dirs, so a skill the user installed directly beats a plugin copy.
 */
export const HOME_SKILL_REL_DIRS = [
  ".agents",
  path.join(".config", "mokun", "skills"),
  path.join(".config", "mokun", "skills-chat"),
  path.join(".config", "mokun", "skills-code"),
  ".claude/skills",
  ".cursor/skills"
] as const;

export function getHomeDir(): string | null {
  return process.env.HOME ?? os.homedir() ?? null;
}

export function getGlobalSkillDiscoveryDirs(): string[] {
  const homeDir = getHomeDir();
  if (!homeDir) return [];
  return HOME_SKILL_REL_DIRS.map((rel) => path.join(homeDir, rel));
}

/** Default install target for imported Claude-style .skill packages. */
export function getMokunGlobalSkillsInstallDir(): string {
  const homeDir = getHomeDir() ?? os.tmpdir();
  return path.join(homeDir, ".config", "mokun", "skills");
}

export function getMokunGlobalChatSkillsInstallDir(): string {
  const homeDir = getHomeDir() ?? os.tmpdir();
  return path.join(homeDir, ".config", "mokun", "skills-chat");
}

/**
 * Persistent per-skill state directory.
 *
 * A skill's one-time setup (install markers, caches, fetched CLIs) needs a
 * place that outlives the chat. Guidance names the two places a
 * skill must NOT use it: the package root is declared read-only, and
 * `skill_output/` belongs to one chat (its session folder). Skills that
 * guessed well invented their own home path; skills that followed our guidance
 * had nowhere to put a setup marker and would re-run setup forever.
 *
 * Lives beside Mokun's other machine-local data (same reasoning as the managed
 * LSP prefix) rather than in the user-visible Chat Workspace: this is machinery,
 * not something the user opens.
 */
function resolveGlobalConfigDir(): string {
  const homeDir = getHomeDir() ?? os.tmpdir();
  return getGlobalConfigDirFromEnv({ homeDir });
}

/** Parent of per-skill state dirs — Mokun-owned, sandbox-writable. */
export function getSkillStateRoot(): string {
  return path.join(resolveGlobalConfigDir(), "skill-state");
}

/** Canonical id grammar: `[a-z0-9-]` segments; plugin ids `<ns>[@<mp>]:<skill>`. */
const ID_SEGMENT = "[a-z0-9](?:[a-z0-9-]*[a-z0-9])?";
const CANONICAL_SKILL_ID_RE = new RegExp(`^${ID_SEGMENT}(?:@${ID_SEGMENT})?(?::${ID_SEGMENT})?$`);

/**
 * One child directory of the state root per skill id — never the root itself,
 * never outside it (the path is exported to skill scripts as
 * `MOKUN_SKILL_STATE` / `CLAUDE_PLUGIN_DATA`; project skills add a `~p<hash>`
 * suffix, see `SkillStateScope`). A canonical id maps injectively:
 * the plugin separator `:` becomes `__` and `@` stays, neither of which a
 * normalized segment can contain. Any other spelling (legacy / hand-built ids)
 * gets a sanitized stem plus `-<8 hex>` of the raw id, so distinct ids never
 * share a directory.
 */
export function getSkillStateDir(skillId: string, scope: SkillStateScope = {}): string {
  const root = getSkillStateRoot();
  const trimmed = skillId.trim();
  const safeId = CANONICAL_SKILL_ID_RE.test(trimmed)
    ? trimmed.replace(/:/g, "__")
    : `${
        trimEnds(trimmed.toLowerCase().replace(/[^a-z0-9]+/g, "-"), "-").slice(0, 48) || "skill"
      }-${skillNameHash(trimmed)}`;
  // A project skill is workspace-controlled: it gets a directory of its own
  // (keyed by its package location) so it never shares the state of a global
  // skill with the same id. `~` is outside every id spelling above.
  const scoped =
    scope.source === "project" && scope.sourceDir
      ? `${safeId}~p${createHash("sha256").update(path.resolve(scope.sourceDir), "utf8").digest("hex").slice(0, 12)}`
      : safeId;
  const dir = path.resolve(root, scoped);
  const rel = path.relative(root, dir);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel) || rel.includes(path.sep)) {
    return path.join(root, "skill");
  }
  return dir;
}

export function getProjectSkillsInstallDir(workspaceRoot: string): string {
  return path.join(workspaceRoot, ".mokun", "skills");
}

export function getProjectChatSkillsInstallDir(workspaceRoot: string): string {
  return path.join(workspaceRoot, ".mokun", "skills-chat");
}

/**
 * The state directory of the one skill a spawn runs for, created on the host so
 * the sandbox can grant exactly it. The root itself is never a grant: a
 * sandboxed command would otherwise plant files in every other skill's state.
 */
export function ensureSkillStateDir(skillId: string, scope: SkillStateScope = {}): string {
  const dir = getSkillStateDir(skillId, scope);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** `dir` when it is a strict child of the state root (created), else null. */
export function ensureSkillStateChild(dir: string): string | null {
  const root = getSkillStateRoot();
  const rel = path.relative(root, path.resolve(dir));
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel) || rel.includes(path.sep)) return null;
  mkdirSync(path.join(root, rel), { recursive: true });
  return path.join(root, rel);
}

/** The global skills directory for the current platform. */
export function getGlobalSkillsDir(): string | null {
  const home = process.env.HOME ?? os.homedir();
  if (!home) return null;
  return path.join(home, ".config", "mokun", "skills");
}
