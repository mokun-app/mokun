/** The talk session's shared vocabulary: the state clients render and the ports it runs on. */

import type { AgentState, StateListener } from "../../contracts/agent-state.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import type { SpeechOutputMode } from "../speech-playback-queue.js";
import type { SpeechStreamRegistry } from "../speech-stream-registry.js";
import type { SpeechSynthesizer } from "../speech-types.js";
import type { TalkPhase, TalkState } from "../../contracts/talk-state.js";

export interface TalkSessionPorts {
  sessionId: string;
  /** The conversation's state container: read, replace, follow. */
  store: {
    getState(): AgentState;
    setState(updater: (prev: AgentState) => AgentState): void;
    subscribe(listener: StateListener): () => void;
  };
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

export type { TalkPhase, TalkState };
