/** The talk session's shared vocabulary: the state clients render and the ports it runs on. */

import type { AgentStore } from "../../agent/store/agent-store.js";
import type { StoreMessage } from "../../agent/store/agent-store-types.js";
import type { PresentationIcon } from "../../contracts/presentation-types.js";
import type { SpeechOutputMode } from "../speech-playback-queue.js";
import type { SpeechStreamRegistry } from "../speech-stream-registry.js";
import type { SpeechSynthesizer } from "../speech-types.js";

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

export interface TalkSessionPorts {
  sessionId: string;
  store: Pick<AgentStore, "getState" | "setState" | "subscribe">;
  synthesizer: SpeechSynthesizer;
  streams: SpeechStreamRegistry;
  /** The composer's send path: queue and steer semantics stay its own; a `clientMessageId` makes a retry admit once. */
  submit(text: string, clientMessageId?: string): Promise<TalkSubmitResult>;
  /** Stops the run (the Stop button's path). */
  cancelRun(): void;
  /** Rewrites an assistant answer in the model's history to the part the user heard. */
  cutHistory(original: string, kept: string): void;
  /** Saves the conversation (a barge-in edit is not a new message). */
  persist(): void;
  settings(): { voiceId?: string | undefined; speed?: number | undefined };
}

export interface TalkSubmitResult {
  success: boolean;
  /** Admitted behind a run that is still generating: the turn begins when that run's follow-up starts. */
  queued?: boolean | undefined;
  /** This `clientMessageId` was admitted before; nothing was sent again. */
  duplicate?: boolean | undefined;
  reason?: string | undefined;
  /** Machine-readable refusal class of the send (e.g. `model_not_found`). */
  code?: string | undefined;
}

export interface TalkStartOptions {
  locale: string;
  output: SpeechOutputMode;
}

export interface TalkSession {
  readonly streamId: string;
  state(): TalkState;
  /** The user's final turn (typed or transcribed): a normal send, spoken reply in `locale`. */
  submit(text: string, locale: string, clientMessageId?: string): Promise<TalkSubmitResult>;
  /** The client played this chunk to its end. */
  played(chunkId: string): boolean;
  /** Barge-in: stop speaking, cancel the run, cut the transcript to what was heard. */
  interrupt(reason: string): Promise<void>;
  stop(): void;
}

export type { StoreMessage };
