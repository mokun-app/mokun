/**
 * Host-side fork for `context: fork` skills.
 *
 * Claude runs a fork skill in an isolated sub-agent; only its result returns.
 * When sub-agents are on, a `load_skill` call naming a fork skill is turned
 * into a `spawn_subagent` call with the same id before the batch is split —
 * so the sub-agent machinery (parent brief, write booking, worktree, report)
 * runs it, and the model receives the report as that call's result. The skill
 * is activated first, so the sub-agent finds its instructions in its own
 * skill context. With sub-agents off, the call stays a plain `load_skill` and
 * the skill section's directive tells the model to follow it inline.
 */

import type { ProviderToolCall } from "../provider/openai-compatible-gateway.js";
import { mapSkillAgentToSubAgentType } from "../skills/skill-execution-context.js";
import { parseNormalizedToolArguments } from "../tools/tool-arg-normalize.js";

export interface ForkSkill {
  name: string;
  agent?: string;
}

/** The skill id/name a `load_skill` call asks for, or undefined. */
export function loadSkillCallTarget(call: ProviderToolCall): string | undefined {
  if (call.function.name !== "load_skill") return undefined;
  const args = parseNormalizedToolArguments(call.function.arguments, { toolName: "load_skill" });
  const raw = args.skill_id ?? args.name;
  return typeof raw === "string" && raw.trim() ? raw.trim() : undefined;
}

/** The `spawn_subagent` call that runs `skill` for `task` (same call id). */
export function forkSkillSpawnCall(
  call: ProviderToolCall,
  skill: ForkSkill,
  task: string
): ProviderToolCall {
  const prompt =
    `Follow the "${skill.name}" skill (its instructions are loaded in your context) for this task:\n\n` +
    (task.trim() ||
      "(the user gave no further task text — apply the skill to the current workspace)") +
    "\n\nReturn the skill's result as your report.";
  return {
    ...call,
    function: {
      name: "spawn_subagent",
      arguments: JSON.stringify({
        prompt,
        description: `Run skill ${skill.name}`.slice(0, 80),
        agent_type: mapSkillAgentToSubAgentType(skill.agent)
      })
    }
  };
}
