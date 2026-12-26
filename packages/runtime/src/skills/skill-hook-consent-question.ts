/** The consent question for one skill package's hooks: its options and its text. */

import {
  resolveSkillHookContainment,
  skillHookContainmentPhrase
} from "../hooks/skill-hook-spawn.js";
import {
  joinedPhrase,
  phrase,
  renderBasePhrase,
  textPhrase
} from "../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../contracts/presentation-types.js";
import { displayCode, displayInline } from "../utils/skill-hook-display.js";
import { skillHookTriggerPhrase } from "./skill-hook-notice.js";
import {
  skillHookPathValues,
  type SkillHookOwner,
  type SkillHookPlanEntry,
  type SkillHookRunPaths
} from "./skill-hooks.js";

export const SKILL_HOOK_APPROVE_OPTION = {
  id: "approve",
  label: phrase("ask.skill_hook.approve")
} as const;
export const SKILL_HOOK_DENY_OPTION = { id: "deny", label: phrase("ask.skill_hook.deny") } as const;

const MAX_LISTED_UNSUPPORTED = 20; // @provenance cap
const MAX_UNSUPPORTED_CHARS = 160; // @provenance cap

/** A fenced block for text already free of fences and control characters. */
function codeBlock(lines: readonly [DisplayPhrase, ...DisplayPhrase[]]): DisplayPhrase {
  return phrase("ask.layout.code_block", { body: joinedPhrase("ask.layout.lines", lines) });
}

/** How the question names the paths Mokun writes into the commands in place of placeholders. */
function placeholderPathsPhrase(
  skill: SkillHookOwner,
  paths: SkillHookRunPaths | undefined
): DisplayPhrase {
  if (!paths) return phrase("ask.skill_hook.placeholders");
  const values = skillHookPathValues(skill, paths);
  return joinedPhrase("ask.layout.lines", [
    phrase("ask.skill_hook.placeholders_shown"),
    phrase("ask.skill_hook.placeholder_skill_dir", { path: displayCode(values.CLAUDE_SKILL_DIR) }),
    phrase("ask.skill_hook.placeholder_project", { path: displayCode(values.CLAUDE_PROJECT_DIR) }),
    phrase("ask.skill_hook.placeholder_data", { path: displayCode(values.CLAUDE_PLUGIN_DATA) })
  ]);
}

/**
 * The consent question: skill, package, every runnable command verbatim with
 * its trigger, the paths substituted for placeholders, what never runs, and
 * what approving does NOT cover. Why an entry never runs is the plan's own
 * diagnostic (the skill notice quotes it to the model) and stays as data.
 */
export function skillHookConsentQuestionPhrase(
  skill: SkillHookOwner,
  plan: readonly SkillHookPlanEntry[],
  paths?: SkillHookRunPaths
): DisplayPhrase {
  const runs = plan
    .filter((entry) => entry.runs)
    .map((entry, index) =>
      joinedPhrase("ask.layout.lines", [
        phrase("ask.skill_hook.hook", { n: index + 1, trigger: skillHookTriggerPhrase(entry) }),
        codeBlock([textPhrase(entry.command)])
      ])
    );
  const never = plan.filter((entry) => !entry.runs);
  const neverLines: DisplayPhrase[] = never
    .slice(0, MAX_LISTED_UNSUPPORTED)
    .map((entry) =>
      textPhrase(
        `${displayInline(`${entry.event}${entry.matcher ? ` [${entry.matcher}]` : ""}`, 120)}${entry.command ? `: ${displayInline(entry.command, MAX_UNSUPPORTED_CHARS)}` : ""} — ${displayInline(entry.reason ?? "unsupported", 240)}`
      )
    );
  if (never.length > MAX_LISTED_UNSUPPORTED) {
    neverLines.push(
      phrase("ask.skill_hook.never_more", { n: never.length - MAX_LISTED_UNSUPPORTED })
    );
  }
  const [firstNever, ...moreNever] = neverLines;
  return joinedPhrase("ask.layout.paragraphs", [
    phrase("ask.skill_hook.intro", {
      skill: displayInline(skill.id, 120),
      containment: skillHookContainmentPhrase(resolveSkillHookContainment())
    }),
    phrase("ask.skill_hook.package", { dir: displayInline(skill.sourceDir, 600) }),
    phrase("ask.skill_hook.would_run"),
    ...runs,
    placeholderPathsPhrase(skill, paths),
    ...(firstNever
      ? [phrase("ask.skill_hook.never_header", { block: codeBlock([firstNever, ...moreNever]) })]
      : []),
    phrase("ask.skill_hook.approving"),
    phrase("ask.skill_hook.ask_again")
  ]);
}

/** {@link skillHookConsentQuestionPhrase} in the base language. */
export function buildSkillHookConsentQuestion(
  skill: SkillHookOwner,
  plan: readonly SkillHookPlanEntry[],
  paths?: SkillHookRunPaths
): string {
  return renderBasePhrase(skillHookConsentQuestionPhrase(skill, plan, paths));
}
