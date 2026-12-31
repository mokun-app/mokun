// What this runtime starts on its own while nobody types: the triggers of
// automations and the care of pull requests.
import { startAgentAutomation } from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { startPullRequestCare } from "./pull-request-care-wiring.js";

/** Starts both; returns the function that stops both. */
export function startUnattendedWork(ctx: GuiRuntimeContext): () => void {
  const stops = [startAgentAutomation(ctx), startPullRequestCare(ctx)];
  return () => {
    for (const stop of stops) stop();
  };
}
