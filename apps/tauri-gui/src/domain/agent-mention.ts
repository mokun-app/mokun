/**
 * `@agent` in the composer: a draft that starts with `@` completes agent
 * handles, and a send that starts with `@handle` of a known agent runs that
 * agent instead of messaging the chat. The rest of the message is the run's
 * extra input. Pure over the agent catalog (`domain/agents.ts`); the runtime
 * starts the run.
 */

import type { AgentView } from "./agents.js";
import type { ComposerCommandView } from "./composer-commands.js";

/** The runtime's agent handle alphabet (`NAME_RE` of `agent-definitions.ts`). */
const MENTION = /^@([A-Za-z0-9][A-Za-z0-9_-]*)(?:\s+([\s\S]*))?$/;

/** The palette category of an agent row. */
export const AGENT_COMMAND_CATEGORY = "Agent";

/** The text after a leading `@` while no whitespace has been typed yet; null otherwise. */
export function agentMentionQuery(draft: string): string | null {
  if (!draft.startsWith("@")) return null;
  const rest = draft.slice(1);
  return /\s/.test(rest) ? null : rest;
}

/** Agent rows for the palette, ranked: handle prefix, title prefix, then anywhere. */
export function agentCompletions(
  agents: readonly AgentView[],
  query: string
): ComposerCommandView[] {
  const needle = query.trim().toLowerCase();
  return agents
    .flatMap((agent) => {
      const handle = agent.name.toLowerCase();
      const title = agent.title.toLowerCase();
      const rank = handle.startsWith(needle)
        ? 0
        : title.startsWith(needle)
          ? 1
          : `${handle} ${title} ${agent.description.toLowerCase()}`.includes(needle)
            ? 2
            : -1;
      return rank < 0 ? [] : [{ rank, agent }];
    })
    .sort((a, b) => a.rank - b.rank || a.agent.name.localeCompare(b.agent.name))
    .map(({ agent }) => ({
      id: agent.name,
      label: agent.title,
      category: AGENT_COMMAND_CATEGORY,
      detail: agent.description,
      group: "agents",
      sigil: "@"
    }));
}

/** The draft after choosing an agent row: `@handle `, ready for the extra input. */
export function insertAgentMention(handle: string): string {
  return `@${handle} `;
}

export interface AgentMention {
  agent: AgentView;
  /** What follows the handle, trimmed; "" when nothing does. */
  extraText: string;
}

/** `@handle rest` of a known agent (handle compared without case), else null so the text goes to the chat. */
export function parseAgentMention(text: string, agents: readonly AgentView[]): AgentMention | null {
  const match = MENTION.exec(text.trim());
  if (!match) return null;
  const handle = (match[1] ?? "").toLowerCase();
  const agent = agents.find((entry) => entry.name.toLowerCase() === handle);
  return agent ? { agent, extraText: (match[2] ?? "").trim() } : null;
}
