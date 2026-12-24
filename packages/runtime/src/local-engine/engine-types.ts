/** What a runtime and the engine host tell each other (`engine-host.ts`, `engine-client.ts`). */

import type { ModelDownload } from "./download-notes.js";
import type { StateOwner } from "./saved-states.js";
import type { DownloadState } from "./model-downloads.js";

/** Whose states the engine saves and loads, and how large they get. */
export interface ModelStates {
  owner: StateOwner;
  bytesPerToken: number;
  /** A whole conversation. */
  mostBytes: number;
}

/** One way to run one model: the same `key` never needs a restart, another one does. */
export interface EngineLaunch {
  key: string;
  /** The model's id as chats name it. */
  model: string;
  command: string;
  /** Without address and key: those are the host's. */
  args: readonly string[];
  /** Unused this long, the engine stops and its memory is free; 0 = stays loaded. No part of `key`. */
  idleMs: number;
  /** Plain memory the model takes, where it is known. */
  needMiB?: number;
  /** Whose states the engine saves and loads; absent where none are kept. */
  states?: ModelStates;
}

/** `waiting`: another chat still uses the loaded model. */
export type EnginePhase = "off" | "waiting" | "loading" | "ready" | "stopping" | "failed";

export type EngineFailureCode =
  | "out-of-memory"
  | "unsupported-model"
  | "damaged-file"
  | "missing-file"
  | "engine-missing"
  /** The engine does not know a start option, or not that value. */
  | "refused-options"
  | "stopped"
  | "unknown";

export interface EngineFailure {
  code: EngineFailureCode;
  /** The engine's own last lines, for the expandable part of an error. */
  detail: string;
}

export interface EngineState {
  phase: EnginePhase;
  /** The model the phase is about; none while off. */
  model?: string;
  failure?: EngineFailure;
  /** With `loading`: other programs leave less memory than the model needs, so the system makes room first. */
  littleMemory?: boolean;
}

export type EngineRequest =
  /** The first message: answers the host's challenge with `EngineHome.proof`. */
  | { type: "hello"; proof: string }
  /** `chat`: the conversation the request goes on with. */
  | { type: "acquire"; id: number; launch: EngineLaunch; chat?: string }
  /** Ends a lease, or a wait for one. */
  | { type: "release"; id: number }
  /** Keep what the engine now holds of this chat on disk when it stops. */
  | { type: "keep-chat"; key: string; chat: string }
  | { type: "forget-chat"; chat: string }
  /** Free the memory as soon as no request runs. */
  | { type: "unload" }
  /** Tell what is being downloaded into this folder, from now on. */
  | { type: "downloads"; dir: string }
  | { type: "download"; dir: string; download: ModelDownload }
  | { type: "resume-download"; id: string }
  | { type: "pause-download"; id: string }
  | { type: "cancel-download"; id: string };

export type EngineReply =
  /** The first message; the host hears nothing else before it was answered. */
  | { type: "challenge"; nonce: string }
  | { type: "ready"; id: number; baseUrl: string; contextTokens?: number }
  | { type: "failed"; id: number; failure: EngineFailure }
  | { type: "state"; state: EngineState }
  | { type: "downloads"; downloads: DownloadState[] };

export class EngineFailureError extends Error {
  constructor(
    readonly failure: EngineFailure,
    model: string
  ) {
    super(`The local engine could not run ${model} (${failure.code})`);
    this.name = "EngineFailureError";
  }
}
