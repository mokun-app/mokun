/**
 * A change of an automation's rules that cannot be made: a stable `code` and a
 * sentence in the caller's UI language (`grant.error.*`, the same failure shape
 * as the Design methods: the IPC server renders `displayPhrases` for the request).
 */

import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";
import type { StepProseKey } from "../../display-catalog/step-prose-en.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";

type GrantKey = Extract<StepProseKey, `grant.error.${string}`>;

export type AgentGrantErrorCode = GrantKey extends `grant.error.${infer Code}` ? Code : never;

export class AgentGrantRefusal extends Error {
  private readonly shown: DisplayPhrase;

  constructor(
    readonly code: AgentGrantErrorCode,
    args?: Record<string, string | number>
  ) {
    const shown = phrase(`grant.error.${code}`, args);
    super(renderBasePhrase(shown));
    this.shown = shown;
  }

  failure(): {
    success: false;
    code: AgentGrantErrorCode;
    error: string;
    displayPhrases: { error: DisplayPhrase };
  } {
    return {
      success: false,
      code: this.code,
      error: this.message,
      displayPhrases: { error: this.shown }
    };
  }
}
