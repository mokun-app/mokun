import type { PresentationIcon } from "./presentation-types.js";

export type SpeechOutputMode = "audio" | "text";

export type TalkPhase = "listening" | "thinking" | "speaking" | "interrupted";

/**
 * The `talk` field of a conversation's state (snapshot and `statePatch`): the
 * being's state is the runtime's, clients draw it. Absent / `null` = talk mode off.
 */
export interface TalkState {
  active: true;
  phase: TalkPhase;
  /** BCP-47 tag of the latest user turn; the reply is spoken in it. */
  locale: string;
  output: SpeechOutputMode;
  streamId: string;
  /** When the session began (ms); `StoreMessage.talk.startedAt` of its messages equals it. */
  startedAt: number;
  /** The user's latest turn as the runtime heard it (what the live caption shows). */
  lastUserText?: string;
  /** What the run does while it is silent (a tool step's label). */
  status?: string;
  /** The running step's icon family; clients draw it beside `status`. */
  statusIcon?: PresentationIcon;
  /** The assistant message a barge-in cut short or dropped. */
  interruptedMessageId?: string;
}
