/**
 * Skill-scoped `hooks:` frontmatter (Claude Code format) → project hook groups.
 *
 *   hooks:
 *     PreToolUse:
 *       - matcher: "Bash"
 *         hooks:
 *           - type: command
 *             command: "${CLAUDE_SKILL_DIR}/scripts/check.sh"
 *
 * Hook commands run inside the agent's shell sandbox (`hooks/skill-hook-spawn.ts`:
 * the same spawn plan, environment and state as the model's own shell
 * commands — unsandboxed only when those are), and still outside the model's
 * per-call approval, so trust fails closed and needs explicit user consent
 * pinned to content. A skill's hooks run
 * only when ALL hold:
 *  - the skill is checked into the opened project (`source: "project"`, not a
 *    plugin copy, real directory inside the workspace's real root);
 *  - the USER approved its current trust hash for this workspace in the
 *    user-level store (`skill-hook-trust-store.ts`, Mokun's config dir — never
 *    a repo file, never writable by the model or the shell sandbox). The hash
 *    (`computeSkillHookTrustHash`) covers the package's real path, the hooks
 *    block and every package file (`skill-hook-package-digest.ts`), so editing
 *    a hook script — or shadowing the skill id from another directory — needs
 *    consent again;
 *  - a host-owned snapshot of exactly that package exists
 *    (`skill-hook-snapshot.ts`): approved hooks run from the copy, with
 *    `${CLAUDE_SKILL_DIR}` / `${CLAUDE_PLUGIN_ROOT}` / `$MOKUN_SKILL_ROOT`
 *    pointing at it, so the sandboxed model cannot swap a script between the
 *    check and the spawn. Path placeholders in a command are inserted quoted
 *    for their shell context (`skill-hook-command.ts`); a command where that
 *    is impossible never runs.
 * Consent is asked through the runtime→GUI question channel by
 * `skill-hook-consent.ts`; the project `.mokun/hooks.json` plays no part.
 *
 * `planSkillHooks` is the one projection of the declared block: which entries
 * run (event + resolved tool match) and which do not and why. The runner
 * groups, the model-facing notice and the consent question all read it.
 */

import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import path from "node:path";

import { MOKUN_HOOK_EVENTS, type MokunHookEvent } from "../hooks/hooks-config-normalize.js";
import type { MokunHookGroupsByEvent } from "../hooks/hook-config-types.js";
import {
  describeSkillHookContainment,
  resolveSkillHookContainment
} from "../hooks/skill-hook-spawn.js";
import { canonicalJson } from "../utils/canonical-json.js";
import { phrase, renderBasePhrase, textPhrase } from "../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../contracts/presentation-types.js";
import {
  resolveSkillHookCommand,
  type SkillHookCommandResolution,
  type SkillHookPathValues
} from "./skill-hook-command.js";
import { displayCode, hookCommandDisplayProblem } from "../utils/skill-hook-display.js";
import {
  compileSkillHookToolMatcher,
  skillHookToolMatchPhrase,
  translateSkillHookToolMatcher,
  type SkillHookToolMatch
} from "./skill-hook-matcher.js";
import { computeSkillPackageDigest } from "./skill-hook-package-digest.js";
import {
  defaultSkillHookSnapshotsRoot,
  skillHookSnapshotPackageDir
} from "./skill-hook-snapshot-paths.js";
import { defaultSkillHookTrustDir, isSkillHookTrusted } from "./skill-hook-trust-store.js";
import { isPathInsideRoot } from "../utils/path-inside-root.js";
import { getSkillStateDir } from "../utils/skill-paths.js";
import type { SkillSurfaceMode } from "./skill-surface.js";
import { asRecord } from "../utils/unknown-record.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export interface SkillHookCommand {
  command: string;
  /** Claude's `timeout` is in seconds. */
  timeoutSec?: number;
  /** Set only for non-`command` hook types (`prompt`, `agent`, …), which Mokun cannot run. */
  type?: string;
}

export interface SkillHookGroupDeclaration {
  matcher?: string;
  hooks: SkillHookCommand[];
}

/** Declared hooks keyed by the event name as written (Claude spelling). */
export type SkillHooksDeclaration = Record<string, SkillHookGroupDeclaration[]>;

export interface SkillHookOwner {
  id: string;
  sourceDir: string;
  source: string;
  pluginRoot?: string | undefined;
  hooks?: SkillHooksDeclaration | undefined;
}

/**
 * Runnable entries one skill may register; later ones are listed as never run.
 * @provenance cap
 */
export const SKILL_HOOK_MAX_RUNNABLE_ENTRIES = 16;

const TOOL_EVENTS: ReadonlySet<string> = new Set([
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure"
]);

/** Mokun events a skill hook can never observe, with the reason. */
const UNREACHABLE_EVENTS: Readonly<Record<string, string>> = {
  SessionStart: "fires when Mokun starts, before any skill is active"
};

function parseCommand(value: unknown): SkillHookCommand | null {
  const hook = asRecord(value);
  if (!hook || typeof hook["type"] !== "string") return null;
  if (hook["type"] !== "command") return { command: "", type: hook["type"] };
  if (typeof hook["command"] !== "string") return null;
  const command = hook["command"].trim();
  if (!command) return null;
  const timeout = hook["timeout"];
  return typeof timeout === "number" && Number.isFinite(timeout) && timeout > 0
    ? { command, timeoutSec: timeout }
    : { command };
}

/** Parse the nested `hooks` frontmatter value; undefined when nothing usable. */
export function parseSkillHooks(raw: unknown): SkillHooksDeclaration | undefined {
  const root = asRecord(raw);
  if (!root) return undefined;
  const out: SkillHooksDeclaration = {};
  for (const [event, groups] of Object.entries(root)) {
    if (!Array.isArray(groups)) continue;
    const parsed = groups.flatMap((entry): SkillHookGroupDeclaration[] => {
      const group = asRecord(entry);
      if (!group || !Array.isArray(group["hooks"])) return [];
      const hooks = group["hooks"].map(parseCommand).filter((h): h is SkillHookCommand => !!h);
      if (hooks.length === 0) return [];
      const matcher = group["matcher"];
      return [{ ...(typeof matcher === "string" ? { matcher } : {}), hooks }];
    });
    if (parsed.length > 0) out[event] = parsed;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** One declared hook entry and whether Mokun runs it. */
export interface SkillHookPlanEntry {
  /** Event and matcher as declared in SKILL.md. */
  event: string;
  matcher?: string;
  /** Command exactly as declared ("" for non-command types). */
  command: string;
  /**
   * What actually runs: placeholders resolved against the paths the plan was
   * made for (`planSkillHooks(skill, paths)`). Absent without paths — such a
   * plan describes, it never builds runner groups.
   */
  resolvedCommand?: string;
  runs: boolean;
  /** What a tool-event entry fires on (absent = every tool / not a tool event). */
  toolMatch?: SkillHookToolMatch;
  timeoutMs?: number;
  /** Why the entry does not run. */
  reason?: string;
}

/** Where one approved package's hooks run: the snapshot copy and the opened workspace. */
export interface SkillHookRunPaths {
  packageDir: string;
  workspaceRoot: string;
}

/** Placeholder values without real paths: checks a command's structure only. */
const PROBE_PATH_VALUES: SkillHookPathValues = {
  CLAUDE_SKILL_DIR: "/probe/package",
  CLAUDE_PLUGIN_ROOT: "/probe/package",
  CLAUDE_PLUGIN_DATA: "/probe/state",
  CLAUDE_PROJECT_DIR: "/probe/project"
};

/** What each path placeholder means for a skill's hooks run from `paths`. */
export function skillHookPathValues(
  skill: Pick<SkillHookOwner, "id" | "source" | "sourceDir">,
  paths: SkillHookRunPaths
): SkillHookPathValues {
  return {
    CLAUDE_SKILL_DIR: paths.packageDir,
    CLAUDE_PLUGIN_ROOT: paths.packageDir,
    CLAUDE_PLUGIN_DATA: getSkillStateDir(skill.id, skill),
    CLAUDE_PROJECT_DIR: paths.workspaceRoot
  };
}

function resolveEntryCommand(
  skill: SkillHookOwner,
  command: string,
  paths: SkillHookRunPaths | undefined
): SkillHookCommandResolution {
  return resolveSkillHookCommand(
    command,
    paths ? skillHookPathValues(skill, paths) : PROBE_PATH_VALUES,
    { skillId: skill.id, projectDir: paths?.workspaceRoot ?? PROBE_PATH_VALUES.CLAUDE_PROJECT_DIR }
  );
}

function unsupportedReason(
  event: string,
  hook: SkillHookCommand,
  matcherReason: string | undefined
): string | undefined {
  if (hook.type) return `\`${hook.type}\` hooks are not supported`;
  if (UNREACHABLE_EVENTS[event]) return UNREACHABLE_EVENTS[event];
  if (!(MOKUN_HOOK_EVENTS as readonly string[]).includes(event)) {
    return `Mokun has no \`${event}\` event`;
  }
  if (matcherReason) return matcherReason;
  const display = hookCommandDisplayProblem(hook.command);
  return display ? `not run because ${display}` : undefined;
}

/**
 * Every declared entry, with its tool match or the reason it does not run.
 * With `paths`, runnable entries carry the exact command that runs there; an
 * entry whose paths cannot be inserted safely does not run.
 */
export function planSkillHooks(
  skill: SkillHookOwner,
  paths?: SkillHookRunPaths
): SkillHookPlanEntry[] {
  const out: SkillHookPlanEntry[] = [];
  let runnable = 0;
  for (const [event, groups] of Object.entries(skill.hooks ?? {})) {
    for (const group of groups) {
      // Claude ignores matchers on prompt/stop events; tool events translate theirs.
      const translation = TOOL_EVENTS.has(event)
        ? translateSkillHookToolMatcher(group.matcher)
        : { supported: true as const };
      for (const hook of group.hooks) {
        let reason = unsupportedReason(
          event,
          hook,
          translation.supported ? undefined : translation.reason
        );
        const resolved =
          reason === undefined ? resolveEntryCommand(skill, hook.command, paths) : undefined;
        if (resolved && !resolved.ok) reason = `not run because ${resolved.reason}`;
        if (reason === undefined && ++runnable > SKILL_HOOK_MAX_RUNNABLE_ENTRIES) {
          reason = `over the limit of ${SKILL_HOOK_MAX_RUNNABLE_ENTRIES} hooks per skill`;
        }
        out.push({
          event,
          ...(group.matcher !== undefined ? { matcher: group.matcher } : {}),
          command: hook.type ? "" : hook.command,
          ...(reason === undefined && paths && resolved?.ok
            ? { resolvedCommand: resolved.command }
            : {}),
          runs: reason === undefined,
          ...(translation.supported && translation.match ? { toolMatch: translation.match } : {}),
          ...(hook.timeoutSec !== undefined ? { timeoutMs: hook.timeoutSec * 1000 } : {}),
          ...(reason !== undefined ? { reason } : {})
        });
      }
    }
  }
  return out;
}

/** `sha256:<hex>` over a package's real path, canonical hooks block and content digest. */
export function skillHookTrustHashFor(
  realDir: string,
  hooks: SkillHooksDeclaration,
  packageDigest: string
): string {
  const material = `mokun-skill-hooks/v2\0${realDir}\0${canonicalJson(hooks)}\0${packageDigest}`;
  return `sha256:${createHash("sha256").update(material).digest("hex")}`;
}

/**
 * The trust hash the user approves for the live package. Undefined (never
 * trustable) when the package cannot be resolved or pinned.
 */
export function computeSkillHookTrustHash(skill: SkillHookOwner): string | undefined {
  if (!skill.hooks) return undefined;
  let realDir: string;
  try {
    realDir = realpathSync(skill.sourceDir);
  } catch (error) {
    noteSuppressedError("skill-hooks.computeSkillHookTrustHash", error, "probe");
    return undefined; // unresolvable package: cannot be pinned
  }
  const digest = computeSkillPackageDigest(realDir);
  return digest ? skillHookTrustHashFor(realDir, skill.hooks, digest) : undefined;
}

/** Whether the skill's origin can be trusted at all: checked into `workspaceRoot`. */
export function isSkillHookSourceEligible(skill: SkillHookOwner, workspaceRoot: string): boolean {
  if (skill.source !== "project" || skill.pluginRoot) return false;
  try {
    return isPathInsideRoot(realpathSync(workspaceRoot), realpathSync(skill.sourceDir));
  } catch (error) {
    noteSuppressedError("skill-hooks.isSkillHookSourceEligible", error, "probe");
    return false; // unresolvable paths are never trusted
  }
}

export type SkillHookStatus =
  | { runs: false; reason: "no-hooks" | "not-project" | "unpinnable" | "snapshot-exposed" }
  | { runs: boolean; reason: "untrusted" | "trusted"; trustHash: string };

/**
 * True when the snapshot root lies inside the workspace (e.g. the workspace is
 * the home directory). The workspace is a sandbox write root, so the agent could
 * then rewrite an approved snapshot — hooks must not run from there.
 */
export function isSkillHookSnapshotRootExposed(
  workspaceRoot: string,
  snapshotsRoot: string
): boolean {
  const root = path.resolve(workspaceRoot);
  const target = path.resolve(snapshotsRoot);
  if (isPathInsideRoot(root, target)) return true;
  try {
    return isPathInsideRoot(realpathSync(root), target);
  } catch (error) {
    noteSuppressedError("skill-hooks.isSkillHookSnapshotRootExposed", error, "probe");
    return true; // an unresolvable workspace is never a safe place to judge from
  }
}

/** The one trust predicate for skill hooks (consent, notice), against the live package. */
export function resolveSkillHookStatus(
  skill: SkillHookOwner,
  workspaceRoot: string,
  configDir: string = defaultSkillHookTrustDir(),
  snapshotsRoot: string = defaultSkillHookSnapshotsRoot()
): SkillHookStatus {
  if (!skill.hooks || Object.keys(skill.hooks).length === 0) {
    return { runs: false, reason: "no-hooks" };
  }
  if (!isSkillHookSourceEligible(skill, workspaceRoot))
    return { runs: false, reason: "not-project" };
  if (isSkillHookSnapshotRootExposed(workspaceRoot, snapshotsRoot)) {
    return { runs: false, reason: "snapshot-exposed" };
  }
  const trustHash = computeSkillHookTrustHash(skill);
  if (!trustHash) return { runs: false, reason: "unpinnable" };
  const trusted = isSkillHookTrusted(workspaceRoot, skill.id, trustHash, configDir);
  return { runs: trusted, reason: trusted ? "trusted" : "untrusted", trustHash };
}

/** A user-approved skill whose snapshot is in place (`SkillHookConsent`). */
export interface ArmedSkillHooks {
  skillId: string;
  trustHash: string;
  /** The snapshot's package copy — what `${CLAUDE_SKILL_DIR}` means at run time. */
  packageDir: string;
  /** The skill's own state folder (`${CLAUDE_PLUGIN_DATA}`), the one skill-state path its hooks may write. */
  stateDir: string;
  /** Planned for `{ packageDir, workspaceRoot }`, so runnable entries carry `resolvedCommand`. */
  plan: readonly SkillHookPlanEntry[];
}

/**
 * Runner groups of approved skills: each runnable entry's `resolvedCommand`
 * (placeholders already inserted for the snapshot and workspace), tool matches
 * compiled against the known MCP server ids. Each group carries its
 * `skillTrust` tag; the runner re-verifies it. An entry without a resolved
 * command never runs (fail closed).
 */
export function buildSkillHookGroups(
  armed: readonly ArmedSkillHooks[],
  knownMcpServerIds: Iterable<string> = []
): MokunHookGroupsByEvent {
  const serverIds = [...knownMcpServerIds];
  const out: MokunHookGroupsByEvent = {};
  for (const skill of armed) {
    const skillTrust = { skillId: skill.skillId, trustHash: skill.trustHash };
    const env = {
      CLAUDE_SKILL_DIR: skill.packageDir,
      CLAUDE_PLUGIN_ROOT: skill.packageDir,
      MOKUN_SKILL_ROOT: skill.packageDir,
      CLAUDE_PLUGIN_DATA: skill.stateDir
    };
    for (const entry of skill.plan) {
      const command = entry.runs ? entry.resolvedCommand : undefined;
      if (!command) continue;
      const matcher = compileSkillHookToolMatcher(entry.toolMatch, serverIds);
      (out[entry.event as MokunHookEvent] ??= []).push({
        ...(matcher !== undefined ? { matcher } : {}),
        hooks: [
          {
            type: "command",
            command,
            env,
            ...(entry.timeoutMs !== undefined ? { timeoutMs: entry.timeoutMs } : {})
          }
        ],
        skillTrust
      });
    }
  }
  return out;
}

const MAX_UNSUPPORTED_TRIGGER_CHARS = 120; // @provenance cap

/**
 * Markdown: the event, its declared matcher and — for a runnable tool-event
 * entry — every Mokun tool it resolves to, each in inline code (a matcher like
 * `mcp__github__.*` must never render as emphasis). A runnable entry is never
 * shortened; an unsupported one (it never runs) is.
 */
export function describeSkillHookTrigger(entry: SkillHookPlanEntry): string {
  return renderBasePhrase(skillHookTriggerPhrase(entry));
}

/** {@link describeSkillHookTrigger} as a catalog phrase (event, matcher and tool names are data). */
export function skillHookTriggerPhrase(entry: SkillHookPlanEntry): DisplayPhrase {
  const declared = entry.matcher?.trim();
  const max = entry.runs ? Infinity : MAX_UNSUPPORTED_TRIGGER_CHARS;
  const event = displayCode(entry.event, max);
  if (!TOOL_EVENTS.has(entry.event) || !entry.runs) {
    return declared
      ? phrase("ask.skill_hook.trigger_matcher", { event, matcher: displayCode(declared, max) })
      : textPhrase(event);
  }
  return phrase("ask.skill_hook.trigger_tools", {
    event,
    matcher: displayCode(declared || "*"),
    tools: skillHookToolMatchPhrase(entry.toolMatch, displayCode)
  });
}

const MAX_NOTICE_COMMAND_CHARS = 160; // @provenance cap

/** One notice line: trigger + command, declared spelling so the model can map it to SKILL.md. */
function describeNoticeEntry(entry: SkillHookPlanEntry): string {
  const command = entry.command
    ? `: ${displayCode(entry.command, entry.runs ? Infinity : MAX_NOTICE_COMMAND_CHARS)}`
    : "";
  return `${describeSkillHookTrigger(entry)}${command}`;
}

function describeEntries(plan: readonly SkillHookPlanEntry[]): { run: string; notRun: string } {
  const run = plan.filter((entry) => entry.runs).map(describeNoticeEntry);
  const notRun = plan
    .filter((entry) => !entry.runs)
    .map((entry) => `${describeNoticeEntry(entry)} (${entry.reason})`);
  return {
    run: run.join("; "),
    notRun: notRun.length > 0 ? ` Never run here: ${notRun.join("; ")}.` : ""
  };
}

/**
 * The skill section's line on its hooks, so the model knows whether the checks
 * the SKILL.md relies on actually run. Computed from `resolveSkillHookStatus`
 * and `planSkillHooks`, the same functions consent and the runner groups use.
 * It never carries anything the model could use to grant trust itself.
 */
export function formatSkillHooksNotice(
  skill: SkillHookOwner,
  surface: SkillSurfaceMode,
  workspaceRoot: string | undefined,
  configDir?: string,
  snapshotsRoot: string = defaultSkillHookSnapshotsRoot()
): string {
  if (!skill.hooks || Object.keys(skill.hooks).length === 0) return "";
  const head = "**Skill hooks:**";
  const notRun = "Do not assume those checks happened.";
  if (surface !== "code" || workspaceRoot === undefined) {
    return `${head} declared, but Mokun did not run them — skill hooks run only in code mode on the opened project. ${notRun}`;
  }
  const status = resolveSkillHookStatus(skill, workspaceRoot, configDir, snapshotsRoot);
  if (status.reason === "no-hooks") return "";
  if (status.reason === "snapshot-exposed") {
    return `${head} declared, but Mokun did not run them — this workspace contains Mokun's hook snapshot folder, so an approved copy could not be protected from edits. ${notRun}`;
  }
  if (status.reason === "not-project") {
    return `${head} declared, but Mokun did not run them — only hooks of skills checked into the opened project can be approved. ${notRun}`;
  }
  if (status.reason === "unpinnable") {
    return `${head} declared, but Mokun did not run them — the skill package cannot be pinned for the user's approval (unreadable, a link that points outside it or does not resolve, or too large to copy: node_modules included). ${notRun}`;
  }
  if (!("trustHash" in status)) return "";
  const packageDir = skillHookSnapshotPackageDir(
    snapshotsRoot,
    workspaceRoot,
    skill.id,
    status.trustHash
  );
  const plan = planSkillHooks(skill, packageDir ? { packageDir, workspaceRoot } : undefined);
  const { run, notRun: never } = describeEntries(plan);
  if (status.runs) {
    const runs = run
      ? `while the skill is active Mokun runs ${run}, from its own copy of the package (path placeholders point at that copy and the project). ${describeSkillHookContainment(resolveSkillHookContainment(), "model")}`
      : "none of its entries can run here.";
    return `${head} the user approved this skill package's hooks for this workspace; ${runs}${never} If the package changes, Mokun asks the user again before running the new version.`;
  }
  return (
    `${head} declared, but the user has not approved them for this workspace, so Mokun does not run them. ` +
    `Only the user can approve them, when Mokun asks; you cannot grant that approval. ${notRun} ` +
    `If those checks matter, tell the user they did not run.` +
    (run ? ` Declared: ${run}.` : "") +
    never
  );
}
