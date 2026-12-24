import { describe, expect, it } from "vitest";

import {
  formatWebFetchRedirectNotice,
  httpFailureAdvice,
  withFailureAdvice,
  prependWebFetchRedirectNotice,
  webFetchErrorPage,
  webFetchPageFromContent
} from "./web-fetch-result.js";

describe("web fetch result formatting", () => {
  it("surfaces redirect truth when requested and final URLs differ", () => {
    const page = webFetchPageFromContent(
      "# Intro",
      "https://docs.example.com/auto-mode",
      "https://docs.example.com/intro"
    );
    expect(formatWebFetchRedirectNotice(page)).toBe(
      "[redirected: https://docs.example.com/auto-mode → https://docs.example.com/intro]"
    );
    expect(prependWebFetchRedirectNotice(page.content, page)).toContain("[redirected:");
    expect(prependWebFetchRedirectNotice(page.content, page)).toContain("# Intro");
  });

  it("marks a failed fetch structurally and keeps the model text in content", () => {
    const failed = webFetchErrorPage("https://a.test/x", "HTTP 404: Not Found", "https://a.test/y");
    expect(failed.failure).toBe("HTTP 404: Not Found");
    expect(failed.content).toBe("Error: HTTP 404: Not Found");
    expect(failed.redirected).toBe(true);
  });

  it("never reads a failure out of the page text", () => {
    const page = webFetchPageFromContent(
      "Error handling in Go\n\nErrors are values.",
      "https://a.test/go"
    );
    expect(page.failure).toBeUndefined();
  });

  it("omits redirect notice when URLs match", () => {
    const page = webFetchPageFromContent("# Same", "https://docs.example.com/page");
    expect(formatWebFetchRedirectNotice(page)).toBeNull();
    expect(prependWebFetchRedirectNotice(page.content, page)).toBe("# Same");
  });
});

describe("HTTP failure advice", () => {
  it("tells a gone page from a refusal and keeps the status prefix", () => {
    expect(httpFailureAdvice("HTTP 404: ")).toContain("do not retry this URL");
    expect(httpFailureAdvice("HTTP 403: Forbidden")).toContain("render_javascript");
    expect(httpFailureAdvice("HTTP 429")).toContain("rate-limiting");
    expect(httpFailureAdvice("HTTP 503: Unavailable")).toContain("one retry");
    expect(httpFailureAdvice("DNS lookup failed")).toBeUndefined();
    expect(withFailureAdvice("Error: HTTP 404: ", "HTTP 404: ")).toMatch(
      /^Error: HTTP 404: \(the page is gone/
    );
    expect(withFailureAdvice("Error: boom", "boom")).toBe("Error: boom");
  });
});
