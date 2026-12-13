import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  classifyAllowedRead,
  grantSuggestions,
  withAllowedRead,
  type AllowedReadHits
} from "./grant-suggestions.js";

const read = (tool: string, args: Record<string, unknown>) =>
  classifyAllowedRead(tool, JSON.stringify(args));

function fold(calls: Array<[string, Record<string, unknown>]>, grants: string[] = []) {
  let hits: AllowedReadHits = {};
  for (const [tool, args] of calls) {
    const allowed = read(tool, args);
    if (allowed) hits = withAllowedRead(hits, allowed);
  }
  return grantSuggestions(hits, grants);
}

describe("grant suggestions", () => {
  it("offers a domain-scoped WebFetch rule per site only after the third distinct site", () => {
    const fetches = (urls: string[]): Array<[string, Record<string, unknown>]> =>
      urls.map((url) => ["web_fetch", { url }]);
    expect(fold(fetches(["https://a.org/1", "https://a.org/2", "https://b.org"]))).toEqual([]);
    expect(
      fold(fetches(["https://a.org/1", "https://b.org", "https://c.org", "https://c.org/x"]))
    ).toEqual(
      ["a.org", "b.org", "c.org"].map((host) => ({
        rule: `WebFetch(domain:${host})`,
        basis: "domains",
        count: 3,
        examples: [host]
      }))
    );
  });

  it("never offers a rule for a bare TLD or a shared hosting suffix", () => {
    const pages: Array<[string, Record<string, unknown>]> = [
      "a.org",
      "b.org",
      "co.uk",
      "github.io"
    ].map((host) => ["web_fetch", { url: `https://${host}/x` }]);
    expect(fold(pages).map((s) => s.rule)).toEqual([
      "WebFetch(domain:a.org)",
      "WebFetch(domain:b.org)"
    ]);
  });

  it("never offers a bare WebFetch or browser rule", () => {
    const pages: Array<[string, Record<string, unknown>]> = [];
    for (const host of ["a.org", "b.org", "c.org"]) {
      pages.push(["web_fetch", { url: `https://${host}` }]);
      pages.push(["browser", { action: "navigate", url: `https://${host}` }]);
    }
    const rules = fold(pages).map((suggestion) => suggestion.rule);
    expect(rules).toHaveLength(6);
    expect(rules).not.toContain("WebFetch");
    expect(rules).not.toContain("browser");
    expect(rules.every((rule) => /^(WebFetch|browser)\(domain:[a-z.]+\)$/.test(rule))).toBe(true);
  });

  it("offers a folder read rule after three files of one folder, not three folders", () => {
    const files = (...paths: string[]): Array<[string, Record<string, unknown>]> =>
      paths.map((path) => ["workspace_read", { path }]);
    expect(fold(files("/in/a.md", "/in/b.md", "/other/c.md"))).toEqual([]);
    expect(fold(files("/in/a.md", "/in/b.md", "/in/c.md"))).toEqual([
      { rule: "Read(//in/**)", basis: "folder", count: 3, examples: ["a.md", "b.md", "c.md"] }
    ]);
  });

  it("is quiet when a grant already covers the folder or the rule", () => {
    const three: Array<[string, Record<string, unknown>]> = ["a", "b", "c"].map((n) => [
      "workspace_read",
      { path: `/in/${n}.md` }
    ]);
    expect(fold(three, ["Read(//in/**)"])).toEqual([]);
    const pages: Array<[string, Record<string, unknown>]> = ["a", "b", "c"].map((n) => [
      "web_fetch",
      { url: `https://${n}.org` }
    ]);
    expect(fold(pages, ["WebFetch"])).toEqual([]);
    expect(fold(pages, ["WebFetch(domain:a.org)"]).map((s) => s.rule)).toEqual([
      "WebFetch(domain:b.org)",
      "WebFetch(domain:c.org)"
    ]);
  });

  it("never offers the filesystem root, the home folder, app state or hidden folders", () => {
    const home = os.homedir();
    const three = (folder: string): Array<[string, Record<string, unknown>]> =>
      ["a", "b", "c"].map((n) => ["workspace_read", { path: path.join(folder, `${n}.md`) }]);
    for (const folder of [
      "/",
      path.dirname(home),
      home,
      path.join(home, "Library", "Mail"),
      path.join(home, ".ssh"),
      path.join(home, "work", ".config")
    ]) {
      expect(fold(three(folder)), folder).toEqual([]);
    }
    expect(fold(three(path.join(home, "work", "reports"))).map((s) => s.basis)).toEqual(["folder"]);
  });

  it("escapes glob characters in a suggested folder", () => {
    const files = ["a", "b", "c"].map((n): [string, Record<string, unknown>] => [
      "workspace_read",
      { path: `/in/[x]*/${n}.md` }
    ]);
    expect(fold(files)[0]!.rule).toBe("Read(//in/[[]x[]][*]/**)");
  });

  it("never counts a write, a deletion or a page action", () => {
    expect(
      read("workspace_replace", { path: "/in/a.md", old_text: "a", new_text: "b" })
    ).toBeUndefined();
    expect(read("workspace_delete", { path: "/in/a.md" })).toBeUndefined();
    expect(read("browser", { action: "type", url: "https://a.org", text: "x" })).toBeUndefined();
    const writes: Array<[string, Record<string, unknown>]> = [1, 2, 3, 4].map((n) => [
      "workspace_delete",
      { path: `/in/${n}.md` }
    ]);
    expect(fold(writes)).toEqual([]);
  });
});
