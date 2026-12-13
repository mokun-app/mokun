/**
 * The "Conversation · N min." divider above the first message of a talk session. The runtime
 * stamps the messages of a session (`talk.startedAt`, `speech/talk/talk-stamp.ts`); the client
 * draws one divider per session. Swift twin: `TalkSessionDivider`.
 */

import { isRecord } from "./is-record.js";

/** Which talk session a message belongs to: the session's start (ms). */
export interface TalkStamp {
  startedAt: number;
}

/** A tolerant read: a malformed stamp is no stamp. */
export function readTalkStamp(value: unknown): TalkStamp | undefined {
  if (!isRecord(value)) return undefined;
  const { startedAt } = value;
  return typeof startedAt === "number" && Number.isFinite(startedAt) ? { startedAt } : undefined;
}

/** Stamps are milliseconds; a runtime that sent seconds is read as such. */
function epochSeconds(stamp: number): number {
  return stamp > 1_000_000_000_000 ? stamp / 1000 : stamp;
}

/** Whole minutes the conversation lasted, at least one. */
export function talkSessionMinutes(startedAt: number, lastAt: number): number {
  const seconds = Math.max(0, epochSeconds(lastAt) - epochSeconds(startedAt));
  return Math.max(1, Math.ceil(seconds / 60));
}

export interface StampedMessage {
  id: string;
  createdAt: number;
  talk?: TalkStamp | undefined;
}

/** Message id → minutes, for the first stamped message of each session. */
export function talkDividerMinutes(messages: readonly StampedMessage[]): Map<string, number> {
  const first = new Map<number, string>();
  const last = new Map<number, number>();
  for (const message of messages) {
    const started = message.talk?.startedAt;
    if (started === undefined) continue;
    if (!first.has(started)) first.set(started, message.id);
    last.set(started, Math.max(last.get(started) ?? 0, message.createdAt));
  }
  const dividers = new Map<string, number>();
  for (const [started, id] of first) {
    dividers.set(id, talkSessionMinutes(started, last.get(started) ?? started));
  }
  return dividers;
}
