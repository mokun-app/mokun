/** The plan route's structured failure codes, as far as the failure handling needs to know them. */

import type { StepProseKey } from "../../agent/presentation/display-catalog/step-prose-en.js";
import { ChatgptPlanAuthError } from "./chatgpt-plan-session.js";

const USAGE_LIMIT_CODE = "subscription_sharing_usage_limit_exceeded";

/**
 * The user's plan (or Mokun's own limit in ChatGPT settings) is spent. HTTP 429
 * before a stream opens, or a `response.failed` event carrying the code once
 * output began; either way waiting seconds cannot help.
 */
export function isChatgptUsageLimitError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { code, providerBody } = error as { code?: unknown; providerBody?: unknown };
  return (
    code === USAGE_LIMIT_CODE ||
    (typeof providerBody === "string" && providerBody.includes(USAGE_LIMIT_CODE)) ||
    error.message.includes(USAGE_LIMIT_CODE)
  );
}

export interface ChatgptFailureCopy {
  kind: "quota_exhausted" | "auth_missing" | "provider_unreachable";
  title: StepProseKey;
  detail: StepProseKey;
}

/** What the user is told for a ChatGPT failure that has its own advice; other failures read generically. */
export function chatgptFailureCopy(error: unknown): ChatgptFailureCopy | undefined {
  if (isChatgptUsageLimitError(error)) {
    return {
      kind: "quota_exhausted",
      title: "error.title.chatgpt_usage_limit",
      detail: "error.detail.chatgpt_usage_limit"
    };
  }
  if (error instanceof ChatgptPlanAuthError && error.kind === "unavailable") {
    return {
      kind: "provider_unreachable",
      title: "error.title.unreachable",
      detail: "chatgpt.signin.unavailable"
    };
  }
  if (error instanceof ChatgptPlanAuthError) {
    return {
      kind: "auth_missing",
      title: "error.title.chatgpt_signin",
      detail: "error.detail.chatgpt_signin"
    };
  }
  return undefined;
}
