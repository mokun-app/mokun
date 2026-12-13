import { describe, expect, it } from "vitest";
import { keyPageUrl } from "./provider-catalog.js";

describe("keyPageUrl", () => {
  const docsUrl = "https://example.test/keys";
  it("offers a hosted provider's page only", () => {
    expect(keyPageUrl({ isLocal: false, docsUrl })).toBe(docsUrl);
    expect(keyPageUrl({ isLocal: true, docsUrl })).toBeUndefined();
    expect(keyPageUrl({ isLocal: false, docsUrl, signIn: "chatgpt-plan" })).toBeUndefined();
    expect(keyPageUrl({ isLocal: false })).toBeUndefined();
  });
});
