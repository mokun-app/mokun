import { describe, expect, it } from "vitest";
import {
  displayHostOf,
  isLocalDevHost,
  isLocalDevUrl,
  normalizeBrowserPaneUrl
} from "./browser-pane-url.js";

describe("normalizeBrowserPaneUrl for path-shaped agent targets", () => {
  it("refuses a dotless or dot-led path instead of inventing a host, keeps real hosts", () => {
    for (const input of ["tests/snap/a.svg", ".mokun/tmp/a.svg"]) {
      const result = normalizeBrowserPaneUrl(input, "agent");
      expect(result.ok).toBe(false);
    }
    expect(normalizeBrowserPaneUrl("example.com/page", "agent")).toEqual({
      ok: true,
      url: "https://example.com/page"
    });
  });
});

describe("normalizeBrowserPaneUrl", () => {
  it("adds http for local dev hosts and https elsewhere", () => {
    expect(normalizeBrowserPaneUrl("localhost:3000")).toEqual({
      ok: true,
      url: "http://localhost:3000/"
    });
    expect(normalizeBrowserPaneUrl("127.0.0.1:8080/app?x=1")).toEqual({
      ok: true,
      url: "http://127.0.0.1:8080/app?x=1"
    });
    expect(normalizeBrowserPaneUrl("[::1]:5173")).toEqual({ ok: true, url: "http://[::1]:5173/" });
    expect(normalizeBrowserPaneUrl("myapp.localhost")).toEqual({
      ok: true,
      url: "http://myapp.localhost/"
    });
    expect(normalizeBrowserPaneUrl("shop.test:8000", "user")).toEqual({
      ok: true,
      url: "http://shop.test:8000/"
    });
    expect(normalizeBrowserPaneUrl("example.com")).toEqual({
      ok: true,
      url: "https://example.com/"
    });
    expect(normalizeBrowserPaneUrl("example.com:8443/path")).toEqual({
      ok: true,
      url: "https://example.com:8443/path"
    });
    expect(normalizeBrowserPaneUrl("//example.com/a")).toEqual({
      ok: true,
      url: "https://example.com/a"
    });
  });

  it("keeps explicit http(s) and about:blank", () => {
    expect(normalizeBrowserPaneUrl("  https://example.com/x ")).toEqual({
      ok: true,
      url: "https://example.com/x"
    });
    expect(normalizeBrowserPaneUrl("http://localhost:3000")).toEqual({
      ok: true,
      url: "http://localhost:3000/"
    });
    expect(normalizeBrowserPaneUrl("ABOUT:BLANK")).toEqual({ ok: true, url: "about:blank" });
  });

  it("rejects other schemes and garbage", () => {
    for (const raw of [
      "javascript:alert(1)",
      "data:text/html,<b>x</b>",
      "chrome://settings",
      "mailto:a@b.c"
    ]) {
      const result = normalizeBrowserPaneUrl(raw);
      expect(result.ok, raw).toBe(false);
    }
    expect(normalizeBrowserPaneUrl("").ok).toBe(false);
    expect(normalizeBrowserPaneUrl("two words").ok).toBe(false);
  });

  it("turns local files into a canonical file:// URL (the host decides which may open)", () => {
    expect(normalizeBrowserPaneUrl("file:///tmp/a%20b/page.html")).toEqual({
      ok: true,
      url: "file:///tmp/a%20b/page.html"
    });
    expect(normalizeBrowserPaneUrl("/tmp/a b/page.html", "agent")).toEqual({
      ok: true,
      url: "file:///tmp/a%20b/page.html"
    });
  });

  it("applies the SSRF rules to agent navigation only", () => {
    expect(normalizeBrowserPaneUrl("http://169.254.169.254/latest", "agent").ok).toBe(false);
    expect(normalizeBrowserPaneUrl("http://192.168.1.20:3000", "user")).toEqual({
      ok: true,
      url: "http://192.168.1.20:3000/"
    });
  });
});

describe("normalizeBrowserPaneUrl search fallback", () => {
  const searchTemplate = "https://duckduckgo.com/?q=%s";
  const asUser = (raw: string) => normalizeBrowserPaneUrl(raw, "user", { searchTemplate });
  const search = (q: string) => ({
    ok: true,
    url: `https://duckduckgo.com/?q=${encodeURIComponent(q)}`
  });

  it("keeps everything that is an address", () => {
    const addresses: Array<[string, string]> = [
      ["about:blank", "about:blank"],
      ["https://example.com/a b", "https://example.com/a%20b"],
      ["//example.com/x", "https://example.com/x"],
      ["example.com", "https://example.com/"],
      ["example.com/path", "https://example.com/path"],
      ["localhost:3000", "http://localhost:3000/"],
      ["localhost", "http://localhost/"],
      ["127.0.0.1", "http://127.0.0.1/"],
      ["[::1]:8080", "http://[::1]:8080/"],
      ["foo.test", "http://foo.test/"],
      ["foo.localhost", "http://foo.localhost/"],
      ["/tmp/a b/page.html", "file:///tmp/a%20b/page.html"]
    ];
    for (const [raw, url] of addresses) expect(asUser(raw), raw).toEqual({ ok: true, url });
  });

  it("searches for phrases and single words that cannot be hosts", () => {
    for (const q of ["two words", "wetter", "c++", "note: buy milk", "what is 2+2?", "foo/bar"]) {
      expect(asUser(q), q).toEqual(search(q));
    }
  });

  it("searches when the bare candidate does not parse", () => {
    expect(asUser("exa mple")).toEqual(search("exa mple"));
    expect(asUser("%zz.com")).toEqual(search("%zz.com"));
  });

  it("keeps the error for a disallowed scheme without whitespace", () => {
    for (const raw of ["javascript:alert(1)", "chrome://x", "data:text/html,x"]) {
      expect(asUser(raw).ok, raw).toBe(false);
    }
  });

  it("never searches for the agent or without a template", () => {
    expect(normalizeBrowserPaneUrl("two words", "agent", { searchTemplate }).ok).toBe(false);
    expect(normalizeBrowserPaneUrl("wetter", "agent", { searchTemplate }).ok).toBe(true);
    expect(normalizeBrowserPaneUrl("two words", "user").ok).toBe(false);
    expect(normalizeBrowserPaneUrl("hello", "user")).toEqual({ ok: true, url: "https://hello/" });
  });
});

describe("url helpers", () => {
  it("recognizes local dev hosts", () => {
    expect(isLocalDevHost("LOCALHOST")).toBe(true);
    expect(isLocalDevHost("[::1]")).toBe(true);
    expect(isLocalDevHost("api.test")).toBe(true);
    expect(isLocalDevHost("example.com")).toBe(false);
    expect(isLocalDevUrl("http://[::1]:5173/app")).toBe(true);
    expect(isLocalDevUrl("https://localhost.example.com/")).toBe(false);
    expect(isLocalDevUrl("about:blank")).toBe(false);
    expect(isLocalDevUrl("not a url")).toBe(false);
  });

  it("labels hosts for action lines", () => {
    expect(displayHostOf("https://example.com/a/b")).toBe("example.com");
    expect(displayHostOf("http://localhost:3000/")).toBe("localhost:3000");
    expect(displayHostOf("about:blank")).toBe("a blank page");
  });
});
