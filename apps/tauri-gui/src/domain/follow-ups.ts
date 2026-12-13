/**
 * Follow-up chips — runtime owner
 * `packages/runtime/src/agent/presentation/follow-ups.ts`: a `suggest_followups`
 * tool row carries `presentation.followUps`, drawn as chips under the newest
 * turn. The runtime normalizes the prompts; this module decodes them and owns
 * the "newest turn" rule.
 */

import { isRecord } from "./is-record.js";

export interface FollowUpsView {
  suggestions: string[];
}

export function readFollowUps(value: unknown): FollowUpsView | undefined {
  if (!isRecord(value) || !Array.isArray(value.suggestions)) return undefined;
  const suggestions = value.suggestions
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  return suggestions.length > 0 ? { suggestions } : undefined;
}

/** Index of the last user message, where the newest turn starts; -1 when there is none. */
export function newestTurnStartIndex(messages: ReadonlyArray<{ role: string }>): number {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]!.role === "user") return index;
  }
  return -1;
}

/** Chips belong to the newest turn only: no user message follows their row. */
export function isNewestTurnRow(
  messages: ReadonlyArray<{ id: string; role: string }>,
  rowId: string
): boolean {
  const index = messages.findIndex((message) => message.id === rowId);
  return index >= 0 && index >= newestTurnStartIndex(messages);
}
