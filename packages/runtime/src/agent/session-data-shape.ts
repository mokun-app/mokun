import { createHash } from "node:crypto";
import type { SessionData } from "./session-store.js";

/**
 * Structural checks for persisted session payloads — the read/validate half of the store; the
 * write/save half lives in session-store.ts.
 */

/** Read a session payload's shape: envelope version, bare legacy, or invalid. */
export function isValidSessionData(data: unknown): data is SessionData {
  if (data === null || typeof data !== "object") return false;
  const obj = data as Record<string, unknown>;
  if (typeof obj.id !== "string" || !obj.id) return false;
  if (!Array.isArray(obj.messages)) return false;
  if (typeof obj.createdAt !== "number") return false;
  if (typeof obj.updatedAt !== "number") return false;
  // Validate first few messages have required shape
  for (let i = 0; i < Math.min(obj.messages.length, 3); i++) {
    const msg = obj.messages[i] as Record<string, unknown> | null;
    if (!msg || typeof msg.role !== "string" || typeof msg.text !== "string") return false;
  }
  return true;
}

type FingerprintMessage = { role: string; text: string; createdAt: number; [key: string]: unknown };

/** The fields that make a message's recency key: what the model and GUI actually project. */
export const ACTIVITY_FIELDS = [
  "role",
  "text",
  "createdAt",
  "reasoning",
  "toolName",
  "toolCallId",
  "toolCalls",
  "modelText",
  "attachmentPaths",
  "documentAttachments",
  "isError",
  "checkpointRunId",
  "citations",
  "inlineWidget"
] as const;

/** One message's identity for recency: a serialization-only difference is no change. */
function messageKey(message: FingerprintMessage): string {
  return JSON.stringify(
    Object.fromEntries(ACTIVITY_FIELDS.map((field) => [field, message[field]]))
  );
}

/** Only the user's own turns move a chat in the sidebar (`isRecencyActivity`). */
export function isRecencyActivity(message: { role: string }): boolean {
  return message.role === "user";
}

/**
 * Session-list recency (`updatedAt`) is the user's activity: the transcript
 * gained a user message, or one changed. A run's own output is not — two chats
 * working side by side would otherwise trade places on every tool result; the
 * row's status mark already shows that a run moved on or finished. Opening an
 * old chat normalizes its record (restore drops transient rows, re-derives
 * todos, falls back to an available model pick, rehydrates the context epoch)
 * without lifting it either, and pure removals (rewind, restore cleanup) are
 * not activity.
 */
export function transcriptHasNewActivity(
  existing: FingerprintMessage[] | undefined,
  next: FingerprintMessage[]
): boolean {
  if (!existing) return true;
  return activityChanged(activityKeys(existing), activityKeys(next.filter(isRecencyActivity)));
}

/**
 * Per-message recency key (sha256 of {@link messageKey}) — the compact form
 * the store persists so a save can run the activity check against stored
 * messages without parsing the transcript back.
 */
export function activityKeys(messages: ReadonlyArray<FingerprintMessage>): string[] {
  return messages.map((message) => createHash("sha256").update(messageKey(message)).digest("hex"));
}

/**
 * Multiset subset test in `transcriptHasNewActivity` terms: false when every
 * `next` key is covered by `existing` (pure removals / reshuffles), true when
 * `next` carries a message `existing` never had.
 */
export function activityChanged(existing: readonly string[], next: readonly string[]): boolean {
  const unmatched = new Map<string, number>();
  for (const key of existing) {
    unmatched.set(key, (unmatched.get(key) ?? 0) + 1);
  }
  for (const key of next) {
    const left = unmatched.get(key) ?? 0;
    if (left === 0) return true;
    unmatched.set(key, left - 1);
  }
  return false;
}
