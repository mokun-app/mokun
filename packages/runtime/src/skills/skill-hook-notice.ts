/**
 * How a skill's planned hooks read to the user and the model: each trigger as a
 * phrase and the notice line in the skill section.
 */

import {
  describeSkillHookContainment,
  resolveSkillHookContainment
} from "../hooks/skill-hook-spawn.js";
import { phrase, renderBasePhrase, textPhrase } from "../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../contracts/presentation-types.js";
import { displayCode } from "../utils/skill-hook-display.js";
import { skillHookToolMatchPhrase } from "./skill-hook-matcher.js";
import {
  defaultSkillHookSnapshotsRoot,
  skillHookSnapshotPackageDir
} from "./skill-hook-snapshot-paths.js";
import type { SkillSurfaceMode } from "./skill-surface.js";
import {
  planSkillHooks,
  resolveSkillHookStatus,
  TOOL_EVENTS,
  type SkillHookOwner,
  type SkillHookPlanEntry
} from "./skill-hooks.js";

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
