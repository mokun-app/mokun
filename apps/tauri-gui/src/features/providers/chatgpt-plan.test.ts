import { describe, expect, it } from "vitest";
import {
  CHATGPT_USAGE_URL,
  readChatgptPlanStatus,
  readChatgptSignOutResult
} from "./chatgpt-plan.js";
import { readProviderEntry, secretLabelFor, urlFieldsFor } from "./provider-catalog.js";

describe("readChatgptPlanStatus", () => {
  it("reads a complete signed-in status", () => {
    expect(
      readChatgptPlanStatus({
        state: "signed_in",
        email: "mira@example.test",
        planUsageEnabled: true,
        usageUrl: "https://chatgpt.com/settings/usage"
      })
    ).toEqual({
      state: "signed_in",
      email: "mira@example.test",
      planUsageEnabled: true,
      usageUrl: "https://chatgpt.com/settings/usage"
    });
  });

  it("keeps an error line and treats a missing flag as plan usage not enabled", () => {
    expect(readChatgptPlanStatus({ state: "needs_reauth", error: "expired" })).toEqual({
      state: "needs_reauth",
      planUsageEnabled: false,
      error: "expired",
      usageUrl: CHATGPT_USAGE_URL
    });
  });

  it("falls back to the known usage page for a non-https link", () => {
    expect(
      readChatgptPlanStatus({ state: "signed_out", usageUrl: "javascript:alert(1)" })?.usageUrl
    ).toBe(CHATGPT_USAGE_URL);
  });

  it("keeps an https sign-in link and drops anything else", () => {
    const link = "https://auth.example.test/authorize?state=abc";
    expect(readChatgptPlanStatus({ state: "signing_in", signInUrl: link })?.signInUrl).toBe(link);
    for (const signInUrl of ["http://auth.example.test/x", "javascript:alert(1)", 7, ""]) {
      expect(readChatgptPlanStatus({ state: "signing_in", signInUrl })).not.toHaveProperty(
        "signInUrl"
      );
    }
  });

  it.each([null, undefined, "signed_in", [], {}, { state: "unknown" }, { state: 3 }])(
    "rejects %j",
    (value) => {
      expect(readChatgptPlanStatus(value)).toBeNull();
    }
  );

  it("unwraps the sign-out answer", () => {
    expect(
      readChatgptSignOutResult({
        status: { state: "signed_out", planUsageEnabled: false },
        revoked: true
      })?.state
    ).toBe("signed_out");
    expect(readChatgptSignOutResult({ revoked: true })).toBeNull();
    expect(readChatgptSignOutResult("x")).toBeNull();
  });
});

describe("sign-in provider entry", () => {
  const wire = {
    id: "chatgpt",
    name: "ChatGPT",
    description: "",
    isLocal: false,
    requiresApiKey: false,
    defaultBaseUrl: "https://api.openai.com/v1",
    isActive: false,
    signIn: "chatgpt-plan"
  };

  it("reads signIn and offers neither a key row nor URL fields", () => {
    const entry = readProviderEntry(wire)!;
    expect(entry.signIn).toBe("chatgpt-plan");
    expect(secretLabelFor(entry.id, entry)).toBeNull();
    expect(urlFieldsFor(entry.id, entry)).toEqual([]);
  });

  it("ignores an unknown signIn value", () => {
    expect(readProviderEntry({ ...wire, signIn: "other" })?.signIn).toBeUndefined();
  });
});
