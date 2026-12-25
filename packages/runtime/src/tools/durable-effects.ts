/**
 * Tools whose effect outlives the chat that called them. An incognito chat
 * leaves nothing behind (`agent/session/incognito-sessions.ts`), so the builtin executor
 * refuses these in one place instead of every handler checking the flag.
 * Every tool that writes outside the chat must have a row here.
 */

export type DurableScope = "memory" | "project" | "global" | "other-chat";

export interface DurableEffect {
  /** Where the effect lands. */
  scope: DurableScope;
  /** What would be kept, phrased for the refusal sentence. */
  keeps: string;
}

export const DURABLE_TOOL_EFFECTS: Readonly<Record<string, DurableEffect>> = {
  extract_memory: { scope: "memory", keeps: "long-term memories" },
  update_project_instructions: { scope: "project", keeps: "the project's instructions" },
  save_project_document: { scope: "project", keeps: "a document in the project" },
  synthesize_skill: { scope: "global", keeps: "an installed skill" },
  send_session_message: { scope: "other-chat", keeps: "a message in another chat" }
};

/** The error result for a durable tool called in an incognito chat; undefined otherwise. */
export function incognitoRefusal(
  toolName: string,
  incognito: boolean | undefined,
  calledAs: string = toolName
): string | undefined {
  const effect = incognito === true ? DURABLE_TOOL_EFFECTS[toolName] : undefined;
  if (!effect) return undefined;
  return JSON.stringify({
    success: false,
    error: `This chat is incognito: ${calledAs} would keep ${effect.keeps} beyond it, so it was not run.`
  });
}
