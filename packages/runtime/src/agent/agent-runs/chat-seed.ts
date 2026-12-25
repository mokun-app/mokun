/**
 * What "make an agent from this chat" starts from: the chat's true first user
 * message and the tools it used, read from the whole transcript — never from
 * the page of messages a client happens to have loaded.
 */

import { userAuthoredText } from "../provenance/user-authored-text.js";

export interface SeedMessage {
  role: string;
  text?: string;
  toolName?: string;
  toolCalls?: ReadonlyArray<{ function?: { name?: string } }>;
  /** A message another conversation sent: not the user's own words. */
  fromSession?: unknown;
  untrustedInput?: { text?: string } | undefined;
  audience?: string;
}

export interface ChatAgentSeed {
  /** Absent when the chat has no user message yet. */
  firstUserMessage?: string;
  /** Tool names in first-use order, unique. */
  toolNames: string[];
}

export function chatAgentSeedOf(messages: readonly SeedMessage[]): ChatAgentSeed {
  const first = messages
    .filter((m) => m.audience !== "control")
    .map((m) => userAuthoredText(m)?.trim())
    .find((text) => text);
  const tools = new Set<string>();
  for (const m of messages) {
    if (m.role === "tool" && m.toolName) tools.add(m.toolName);
    for (const call of m.toolCalls ?? []) {
      if (call.function?.name) tools.add(call.function.name);
    }
  }
  return { ...(first ? { firstUserMessage: first } : {}), toolNames: [...tools] };
}
