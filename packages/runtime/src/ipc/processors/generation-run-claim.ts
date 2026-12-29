/**
 * Submit-time gate: a chat another process is running a turn in (`mokun exec --continue`, a
 * second runtime) is not sent to. The refusal comes before admission, so the composer keeps
 * the text.
 */

import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";

export interface RunElsewhereRejection {
  success: false;
  reason: string;
  code: "running_elsewhere";
  /** Runtime-only: the IPC layer shows `reason` in the caller's UI language, then drops this. */
  displayPhrases: { reason: DisplayPhrase };
}

export function rejectRunElsewhere(
  deps: Pick<IpcServerDeps, "claimForRun">
): RunElsewhereRejection | undefined {
  if (deps.claimForRun?.() !== false) return undefined;
  const reason = phrase("send.refused.running_elsewhere");
  return {
    success: false,
    reason: renderBasePhrase(reason),
    code: "running_elsewhere",
    displayPhrases: { reason }
  };
}
