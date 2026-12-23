/** What a runtime and the engine host tell each other (`engine-host.ts`, `engine-client.ts`). */

/** One way to run one model: the same `key` never needs a restart, another one does. */
export interface EngineLaunch {
  key: string;
  /** The model's id as chats name it. */
  model: string;
  command: string;
  /** Without address and key: those are the host's. */
  args: readonly string[];
  /** Unused this long, the engine stops and its memory is free; 0 = stays loaded. */
  idleMs: number;
}

/** `waiting`: another chat still uses the loaded model. */
export type EnginePhase = "off" | "waiting" | "loading" | "ready" | "stopping" | "failed";

export type EngineFailureCode =
  | "out-of-memory"
  | "unsupported-model"
  | "damaged-file"
  | "missing-file"
  | "engine-missing"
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
}

export type EngineRequest =
  | { type: "acquire"; id: number; launch: EngineLaunch }
  /** Ends a lease, or a wait for one. */
  | { type: "release"; id: number }
  /** Free the memory as soon as no request runs. */
  | { type: "unload" };

export type EngineReply =
  | { type: "ready"; id: number; baseUrl: string; contextTokens?: number }
  | { type: "failed"; id: number; failure: EngineFailure }
  | { type: "state"; state: EngineState };

export class EngineFailureError extends Error {
  constructor(
    readonly failure: EngineFailure,
    model: string
  ) {
    super(`The local engine could not run ${model} (${failure.code})`);
    this.name = "EngineFailureError";
  }
}
