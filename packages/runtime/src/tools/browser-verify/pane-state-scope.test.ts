import { describe, expect, it } from "vitest";

import { paneStateScope, scopeStorageState } from "./pane-state-scope.js";

describe("scopeStorageState", () => {
  const cookie = (domain: string) => ({ name: "s", value: "v", domain, path: "/" });
  const state = JSON.stringify({
    cookies: [
      cookie("localhost"),
      cookie(".bank.example"),
      cookie("127.0.0.1"),
      cookie("::1"),
      cookie(".other.example")
    ],
    origins: [
      { origin: "http://localhost:5173", localStorage: [] },
      { origin: "https://app.bank.example", localStorage: [{ name: "t", value: "SECRET" }] },
      { origin: "https://other.example", localStorage: [] }
    ]
  });

  it("keeps loopback cookies and origins only, by default", () => {
    const scoped = JSON.parse(scopeStorageState(state, paneStateScope())!) as {
      cookies: Array<{ domain: string }>;
      origins: Array<{ origin: string }>;
    };
    expect(scoped.cookies.map((c) => c.domain)).toEqual(["localhost", "127.0.0.1", "::1"]);
    expect(scoped.origins.map((o) => o.origin)).toEqual(["http://localhost:5173"]);
    expect(JSON.stringify(scoped)).not.toContain("SECRET");
  });

  it("adds exactly the approved site: cookies that apply to its host, its origin", () => {
    const scoped = JSON.parse(
      scopeStorageState(state, paneStateScope("https://app.bank.example/account"))!
    ) as { cookies: Array<{ domain: string }>; origins: Array<{ origin: string }> };
    expect(scoped.cookies.map((c) => c.domain)).toEqual([
      "localhost",
      ".bank.example",
      "127.0.0.1",
      "::1"
    ]);
    expect(scoped.origins.map((o) => o.origin)).toEqual([
      "http://localhost:5173",
      "https://app.bank.example"
    ]);
    expect(JSON.stringify(scoped)).not.toContain("other.example");
  });

  it("yields nothing for a snapshot without in-scope state or for junk", () => {
    expect(
      scopeStorageState(
        JSON.stringify({ cookies: [cookie(".bank.example")], origins: [] }),
        paneStateScope()
      )
    ).toBeUndefined();
    expect(scopeStorageState("not json", paneStateScope())).toBeUndefined();
  });

  it("does not treat look-alike hosts as local or as the approved site", () => {
    const scope = paneStateScope("https://app.bank.example/");
    for (const domain of [
      "localhost.evil.example",
      "127.0.0.1.evil.example",
      "0.0.0.0",
      "app.test",
      "evilbank.example",
      "bank.example.evil.net"
    ]) {
      expect(scope.cookie({ domain }), domain).toBe(false);
    }
    expect(scope.cookie({ domain: ".localhost" })).toBe(true);
    expect(scope.cookie({ domain: "app.bank.example" })).toBe(true);
  });
});
