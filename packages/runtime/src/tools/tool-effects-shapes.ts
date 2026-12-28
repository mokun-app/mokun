/** The row shapes of calls that change no file, shared by the effect rows. */

import type { ToolEffectSpec } from "./tool-effects.js";

export const READ_ONLY: ToolEffectSpec = {
  writesFiles: false,
  pathArguments: [],
  checkpointedBy: "none",
  pathObservation: "shell",
  postWriteDiagnostics: false
};

export const PARALLEL_READ: ToolEffectSpec = { ...READ_ONLY, parallelSafe: true };

export const OBSERVE_POLL: ToolEffectSpec = { ...READ_ONLY, observesLiveState: "poll" };
export const OBSERVE_WAIT: ToolEffectSpec = { ...READ_ONLY, observesLiveState: "wait" };
