/**
 * Why `runAgent` does not start a run for a reason no preflight code names: a
 * sentence in the caller's UI language (`run.error.*`; the IPC server renders
 * `displayPhrases` for the request).
 */

import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";
import type { StepProseKey } from "../../display-catalog/step-prose-en.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";

type RunKey = Extract<StepProseKey, `run.error.${string}`>;

export type AgentRunErrorCode = RunKey extends `run.error.${infer Code}` ? Code : never;

export function runRefused(code: AgentRunErrorCode): {
  success: false;
  error: string;
  displayPhrases: { error: DisplayPhrase };
} {
  const error = phrase(`run.error.${code}`);
  return { success: false, error: renderBasePhrase(error), displayPhrases: { error } };
}
