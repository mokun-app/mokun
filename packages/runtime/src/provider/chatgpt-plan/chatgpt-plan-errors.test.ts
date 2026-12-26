import { describe, expect, it } from "vitest";

import { normalizeProviderError } from "../provider-errors.js";
import { isQuotaExhaustedError } from "../provider-error-classes.js";
import { isChatgptUsageLimitError } from "./chatgpt-plan-errors.js";
import { ChatgptPlanAuthError } from "./chatgpt-plan-session.js";

const LIMIT_BODY = JSON.stringify({
  error: { code: "subscription_sharing_usage_limit_exceeded", message: "Usage limit" }
});

function httpError(status: number, providerBody: string): Error {
  return Object.assign(new Error(`Provider request failed with ${status}: ${providerBody}`), {
    status,
    providerBody
  });
}

describe("ChatGPT plan failures", () => {
  it("knows a spent plan from the HTTP body and from a mid-stream failure event", () => {
    expect(isChatgptUsageLimitError(httpError(429, LIMIT_BODY))).toBe(true);
    expect(
      isChatgptUsageLimitError(
        Object.assign(new Error("Usage limit"), {
          code: "subscription_sharing_usage_limit_exceeded"
        })
      )
    ).toBe(true);
    expect(
      isChatgptUsageLimitError(httpError(429, '{"error":{"code":"rate_limit_exceeded"}}'))
    ).toBe(false);
    expect(isChatgptUsageLimitError("not an error")).toBe(false);
  });

  it("treats it as spent quota, which no retry loop should wait out", () => {
    expect(isQuotaExhaustedError(httpError(429, LIMIT_BODY))).toBe(true);
  });

  it("names the usage limit and where to look, as a quota failure", () => {
    const normalized = normalizeProviderError(httpError(429, LIMIT_BODY));
    expect(normalized.kind).toBe("quota_exhausted");
    expect(normalized.title).toBe("ChatGPT usage limit reached");
    expect(normalized.detail).toContain("chatgpt.com/settings/usage");
  });

  it("sends the user to the sign-in for every sign-in failure but a hiccup", () => {
    for (const kind of ["signed_out", "needs_reauth", "plan_usage_disabled", "client"] as const) {
      const normalized = normalizeProviderError(new ChatgptPlanAuthError(kind));
      expect(normalized.kind).toBe("auth_missing");
      expect(normalized.title).toBe("ChatGPT sign-in needed");
    }
    const hiccup = normalizeProviderError(new ChatgptPlanAuthError("unavailable"));
    expect(hiccup.kind).toBe("provider_unreachable");
    // A catalog phrase, so every language reads it; the English message is only the base.
    expect(hiccup.detailPhrase).toEqual({ key: "chatgpt.signin.unavailable" });
  });
});
