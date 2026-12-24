/**
 * Typed skill slash → composer command hint + its `$ARGUMENTS`.
 *
 * The slash resolution (`resolveSlashCommand`) already split the command from
 * its arguments with the one command grammar (`/p:review`, `/review` for a
 * plugin's bare name, a slash_command alias, a legacy `my.skill` id). Re-stripping
 * the input by the hint id missed every spelling that differs from the id and
 * leaked «/p:review x» into `$ARGUMENTS`, so the resolution's split is the owner.
 */

import type { SlashCommandResult } from "../../skills/slash-handler.js";
import type { AgentStore } from "../store/agent-store.js";
import type { ComposerCommandHint } from "../commands.js";

/** Command token of a typed slash — same grammar as `resolveSlashCommand`. */
const TYPED_SLASH_COMMAND_RE = /^\/([\w.:@-]+)(?:\s|$)/;

export interface TypedSkillCommand {
  hint: ComposerCommandHint;
  /** Text after the typed command — the invocation's `$ARGUMENTS` ("" when none). */
  arguments: string;
}

export function resolveTypedSkillCommand(
  trimmedInput: string,
  slash: SlashCommandResult | undefined
): TypedSkillCommand | undefined {
  const skill = slash?.matched ? slash.skill : null;
  if (!skill) return undefined;
  const typed = trimmedInput.match(TYPED_SLASH_COMMAND_RE)?.[1];
  const id = typed ?? (skill.slashCommand ?? `/${skill.id}`).replace(/^\//, "");
  return {
    hint: {
      id,
      label: skill.name,
      category: "Skill",
      detail: skill.description,
      instruction: `Use the ${skill.name} skill instructions for this turn.`,
      source: "skill",
      skillId: skill.id
    },
    arguments: slash?.arguments ?? ""
  };
}

/**
 * Await the invoked skill's hook consent with the submit already marked
 * generating. The consent question can stay open for minutes, and a second
 * send queues only while `generating` is set (`resolveComposerSendDisposition`)
 * — marked later, it would start a concurrent run. A failure clears the mark
 * before rethrowing (the send paths also reset it in their own catch).
 */
export async function prepareSkillHooksWhileGenerating(
  store: Pick<AgentStore, "setState" | "setLoading">,
  prepare: () => Promise<void>
): Promise<void> {
  store.setState((prev) => ({ ...prev, isPaused: false, generating: true }));
  store.setLoading(true);
  try {
    await prepare();
  } catch (error) {
    store.setState((prev) => ({ ...prev, generating: false }));
    store.setLoading(false);
    throw error;
  }
}
