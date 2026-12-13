/**
 * The runtime's `talk` field of a chat (snapshot and `statePatch`; `null` or absent = talk mode
 * off). The runtime owns the being's phase and the live words; clients draw them.
 * Contract: `packages/runtime/src/speech/talk/talk-types.ts` (`TalkState`).
 */

import { isRecord } from "./is-record.js";

/** The phases the runtime reports; `interrupted` falls back to `listening` after about 700 ms. */
export type TalkPhase = "listening" | "thinking" | "speaking" | "interrupted";

const PHASES: ReadonlySet<string> = new Set(["listening", "thinking", "speaking", "interrupted"]);

export interface TalkState {
  phase: TalkPhase;
  /** BCP-47 tag of the latest user turn; the reply is spoken in it. */
  locale: string;
  output: "audio" | "text";
  /** The talk stream of this session: only a state carrying the controller's id is its own. */
  streamId: string;
  /** When the session began (ms). */
  startedAt: number;
  /** The user's latest turn as the runtime heard it (the live caption). */
  lastUserText: string | undefined;
  /** What the run does while it is silent (a tool step's label). */
  status: string | undefined;
  /** The running step's icon family, beside `status`. */
  statusIcon: string | undefined;
  /** The assistant message a barge-in cut short or dropped. */
  interruptedMessageId: string | undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** A tolerant read: `null` for off, for a malformed value and for a state without a stream. */
export function readTalkState(value: unknown): TalkState | null {
  if (!isRecord(value) || value.active !== true) return null;
  const streamId = text(value.streamId);
  if (streamId === undefined) return null;
  return {
    phase:
      typeof value.phase === "string" && PHASES.has(value.phase)
        ? (value.phase as TalkPhase)
        : "listening",
    locale: text(value.locale) ?? "",
    output: value.output === "text" ? "text" : "audio",
    streamId,
    startedAt: typeof value.startedAt === "number" ? value.startedAt : 0,
    lastUserText: text(value.lastUserText),
    status: text(value.status),
    statusIcon: text(value.statusIcon),
    interruptedMessageId: text(value.interruptedMessageId)
  };
}

/** Same state for rendering: a patch that repeats it must not re-render the talk screen. */
export function sameTalkState(a: TalkState | null, b: TalkState | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return (
    a.phase === b.phase &&
    a.locale === b.locale &&
    a.output === b.output &&
    a.streamId === b.streamId &&
    a.startedAt === b.startedAt &&
    a.lastUserText === b.lastUserText &&
    a.status === b.status &&
    a.statusIcon === b.statusIcon &&
    a.interruptedMessageId === b.interruptedMessageId
  );
}
