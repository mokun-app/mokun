/**
 * What the user reads when the ChatGPT plan sign-in fails: every failure is a
 * display-catalog phrase (`chatgpt.signin.*`), so the sign-in sheet shows it in
 * the client's UI language (`ChatgptPlanStatus.displayPhrases`, resolved by the
 * IPC layer) while `message` keeps the base-language text.
 */

import {
  phrase,
  renderBasePhrase
} from "../../agent/presentation/display-catalog/render-phrase.js";
import type { StepProseKey } from "../../agent/presentation/display-catalog/step-prose-en.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { SignInWaitEnded } from "../../utils/oauth-loopback.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

export type ChatgptPlanAuthErrorKind =
  "signed_out" | "needs_reauth" | "plan_usage_disabled" | "client" | "unavailable";

/** A sign-in failure whose text is a catalog phrase. */
export class ChatgptPlanSignInFailure extends Error {
  constructor(readonly copy: DisplayPhrase) {
    super(renderBasePhrase(copy));
    this.name = "ChatgptPlanSignInFailure";
  }
}

/** The phrase for a failure of the token source (`kind` says whether signing in again helps). */
export function authErrorPhrase(kind: ChatgptPlanAuthErrorKind): DisplayPhrase {
  return phrase(`chatgpt.signin.${kind}`);
}

/** A typed failure of one sign-in step: `key` is a `chatgpt.signin.*` catalog key. */
export function signInFailure(
  key: Extract<StepProseKey, `chatgpt.signin.${string}`>,
  args?: Record<string, string>
): ChatgptPlanSignInFailure {
  return new ChatgptPlanSignInFailure(phrase(key, args));
}

/** The phrase behind any sign-in error; a failure Mokun did not type keeps its own text as data. */
export function signInErrorPhrase(error: unknown): DisplayPhrase {
  if (error instanceof SignInWaitEnded) return phrase(`chatgpt.signin.${error.reason}`);
  return error instanceof ChatgptPlanSignInFailure
    ? error.copy
    : phrase("chatgpt.signin.failed", { detail: unknownErrorMessage(error) });
}
