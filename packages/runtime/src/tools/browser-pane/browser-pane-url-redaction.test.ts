import { describe, expect, it } from "vitest";

import { redactBrowserPaneUrl } from "./browser-pane-url-redaction.js";

describe("redactBrowserPaneUrl", () => {
  it("redacts token-bearing query values and leaves the rest", () => {
    expect(
      redactBrowserPaneUrl("https://api.example.test/cb?code=abc123&state=x&q=hi&token=zzz")
    ).toBe("https://api.example.test/cb?code=redacted&state=x&q=hi&token=redacted");
  });

  it("redacts an implicit-flow fragment token and returns non-URL text unchanged", () => {
    expect(redactBrowserPaneUrl("https://app.example.test/#access_token=abc&x=1")).toBe(
      "https://app.example.test/#redacted"
    );
    expect(redactBrowserPaneUrl("not a url")).toBe("not a url");
  });
});
