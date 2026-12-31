/**
 * Marks the messages of a talk session so every client draws the same
 * conversation divider: what the user said (a final turn becomes a user
 * message) and what the run answered while the session was on.
 */

import type { StoreMessage } from "../../contracts/store-message.js";

/** Stamps the unstamped user and assistant messages from `startedAt` on; returns the same array when nothing changed. */
export function stampTalkMessages(messages: StoreMessage[], startedAt: number): StoreMessage[] {
  let changed = false;
  const next = messages.map((message) => {
    const spoken =
      (message.role === "user" || message.role === "assistant") &&
      message.audience !== "control" &&
      message.talk === undefined &&
      message.createdAt >= startedAt &&
      message.fromSession === undefined &&
      message.pullRequestNews === undefined;
    if (!spoken) return message;
    changed = true;
    return { ...message, talk: { startedAt } };
  });
  return changed ? next : messages;
}
