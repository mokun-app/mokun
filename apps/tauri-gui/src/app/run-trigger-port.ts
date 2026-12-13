/**
 * The transcript's trigger bubble for an agent's run chat: the chat's session
 * `origin` plus its first user message become a `RunTriggerPort`
 * (`features/chat/RunTriggerRow.tsx`). Only a transcript that starts at the
 * run's own first message qualifies — a window cut short of it has no
 * trigger message to replace.
 */

import type { SessionRunOrigin } from "../application/session-store.js";
import { runTriggerView } from "../domain/agent-run-chat.js";
import type { AgentView } from "../domain/agents.js";
import type { RunTriggerPort } from "../features/chat/RunTriggerRow.js";
import { readVisibleMessages } from "../features/chat/timeline-rows.js";

export function runTriggerPort(input: {
  origin: SessionRunOrigin | undefined;
  messages: ReadonlyArray<unknown>;
  olderAvailable: boolean;
  agent: AgentView | undefined;
  onOpenAgent: (name: string) => void;
}): RunTriggerPort | undefined {
  const { origin, agent } = input;
  if (!origin || input.olderAvailable) return undefined;
  const first = readVisibleMessages(input.messages).find((message) => message.role === "user");
  if (!first) return undefined;
  const view = runTriggerView(origin, first, agent);
  return {
    messageId: first.id,
    agent: origin.agent,
    glyph: view.glyph,
    summary: view.summary,
    detail: view.detail,
    onOpenAgent: () => input.onOpenAgent(origin.agent)
  };
}
