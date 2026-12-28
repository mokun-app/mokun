/** What each action of `debug_program` does, for the effect registry. */

import { debugActionOf, type DebugAction } from "./debug-call.js";
import { OBSERVE_POLL, OBSERVE_WAIT, READ_ONLY } from "./tool-effects-shapes.js";
import type { ToolEffectSpec } from "./tool-effects.js";

/** The program may change files of the workspace while it runs; no snapshot is taken of them. */
const RUNS_PROGRAM: ToolEffectSpec = { ...READ_ONLY, uncheckpointedMutation: true };
const STARTS_PROGRAM: ToolEffectSpec = { ...RUNS_PROGRAM, executesCode: true };

/** The same step again is the next step: such calls are judged by their result. */
function effectsOf(action: DebugAction | undefined): ToolEffectSpec {
  switch (action) {
    case "variables":
      return OBSERVE_POLL;
    case "pause":
      return OBSERVE_WAIT;
    case "breakpoints":
    case "stop":
      return READ_ONLY;
    case "continue":
    case "step":
      return { ...RUNS_PROGRAM, observesLiveState: "wait" };
    case "evaluate":
      return { ...RUNS_PROGRAM, observesLiveState: "poll" };
    default:
      return STARTS_PROGRAM;
  }
}

export const DEBUG_PROGRAM_EFFECTS: ToolEffectSpec = {
  ...STARTS_PROGRAM,
  resolveCall: (args) => effectsOf(debugActionOf(args))
};
