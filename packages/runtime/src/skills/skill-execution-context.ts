/**
 * `context: fork` + `agent:` frontmatter (Claude Code skill semantics).
 *
 * Claude runs a fork skill in an isolated sub-agent — the skill body is the
 * sub-agent's task, and only its result returns to the conversation. Mokun
 * forks on the host when the model loads one while sub-agents are on
 * (`agent/skill-fork.ts`: the `load_skill` call becomes a `spawn_subagent`
 * call). A skill started by its slash command is already active, so its
 * section still tells the model to delegate through `spawn_subagent`, whose
 * sub-agents receive the active skill bodies in their own prompt.
 *
 * The skill section lives in the prompt prefix, so it cannot know whether
 * `spawn_subagent` is on this request (it is offered only while the user
 * enabled sub-agents, and never to a sub-agent). On code the directive is
 * therefore conditional; chat never offers sub-agents, so there it says to
 * run inline without naming the tool.
 */

import type { SkillSurfaceMode } from "./skill-surface.js";
import type { SubAgentType } from "../agent/sub-agent/types.js";
import { normalizeSubAgentType } from "../agent/orchestrator/sub-agent-tool-args.js";

export type SkillExecutionContext = "fork";

/** Frontmatter `context` → execution context; anything but `fork` is inline. */
export function parseSkillExecutionContext(raw: unknown): SkillExecutionContext | undefined {
  return typeof raw === "string" && raw.trim().toLowerCase() === "fork" ? "fork" : undefined;
}

/**
 * Claude `agent:` → `spawn_subagent` `agent_type`. Mokun offers `general`
 * (full tools) and `explore` (read-only); Claude's read-only built-ins
 * (`Explore`, `Plan`) map to `explore`, everything else — `general-purpose`
 * (the default) and custom agents Mokun cannot load — to `general`.
 */
export function mapSkillAgentToSubAgentType(agent: string | undefined): SubAgentType {
  return normalizeSubAgentType(agent);
}

/** Directive for a fork skill's injected section; "" for inline skills. */
export function formatSkillForkDirective(
  skill: {
    name: string;
    executionContext?: SkillExecutionContext | undefined;
    agent?: string | undefined;
  },
  surface: SkillSurfaceMode
): string {
  if (skill.executionContext !== "fork") return "";
  if (surface === "chat") {
    return (
      "**Execution context: fork.** The author meant this skill to run as an isolated sub-agent that " +
      "returns only its result. Sub-agents are not available here: follow the skill directly in this " +
      "conversation and keep your reply to that result."
    );
  }
  const agentType = mapSkillAgentToSubAgentType(skill.agent);
  return [
    "**Execution context: fork.** This skill runs as an isolated sub-agent; only its result comes back here.",
    "- Loaded with `load_skill` while sub-agents are on: Mokun already ran it in a sub-agent and that call's " +
      "result is the sub-agent's report — relay the result, do not redo the work.",
    `- Started another way (the user ran its slash command) and \`spawn_subagent\` is on your tool list: call it once ` +
      `with \`agent_type: "${agentType}"\` and a \`prompt\` that says "Follow the ${skill.name} skill (loaded in your context)" ` +
      "plus the user's full task and any arguments. Do not do the skill's work yourself; report the sub-agent's result.",
    "- Otherwise (no sub-agents here, or you are already that sub-agent): follow the skill directly — inline, not isolated."
  ].join("\n");
}
