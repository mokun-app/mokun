import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BROWSER_SEARCH_ENGINES,
  browserSearchUrl,
  resolveBrowserSearchTemplate
} from "./browser-pane-search-engines.js";

const DUCK = "https://duckduckgo.com/?q=%s";

describe("browser search engine catalog", () => {
  it("gives every engine but custom an https template with exactly one placeholder", () => {
    for (const engine of BROWSER_SEARCH_ENGINES) {
      if (engine.id === "custom") {
        expect(engine.template).toBeUndefined();
        continue;
      }
      expect(engine.template, engine.id).toMatch(/^https:\/\//);
      expect(engine.template!.split("%s").length - 1, engine.id).toBe(1);
    }
    expect(new Set(BROWSER_SEARCH_ENGINES.map((e) => e.id)).size).toBe(
      BROWSER_SEARCH_ENGINES.length
    );
  });

  it("resolves the chosen engine and falls back to DuckDuckGo", () => {
    expect(resolveBrowserSearchTemplate("google", "")).toBe("https://www.google.com/search?q=%s");
    expect(resolveBrowserSearchTemplate(undefined, undefined)).toBe(DUCK);
    expect(resolveBrowserSearchTemplate("nope", "")).toBe(DUCK);
  });

  it("accepts a custom http(s) template with a placeholder", () => {
    expect(resolveBrowserSearchTemplate("custom", " https://s.example/?q=%s ")).toBe(
      "https://s.example/?q=%s"
    );
    expect(resolveBrowserSearchTemplate("custom", "http://localhost:8080/s?q={searchTerms}")).toBe(
      "http://localhost:8080/s?q={searchTerms}"
    );
  });

  it("falls back for an empty or invalid custom template", () => {
    for (const bad of [
      "",
      "   ",
      "https://s.example/?q=",
      "ftp://s.example/?q=%s",
      "javascript:%s",
      "not a url %s"
    ]) {
      expect(resolveBrowserSearchTemplate("custom", bad), bad).toBe(DUCK);
    }
    expect(resolveBrowserSearchTemplate("custom", undefined)).toBe(DUCK);
  });

  it("encodes the query into every placeholder", () => {
    expect(browserSearchUrl(DUCK, "c++ & más $&")).toBe(
      "https://duckduckgo.com/?q=c%2B%2B%20%26%20m%C3%A1s%20%24%26"
    );
    expect(browserSearchUrl("https://x.example/%s/{searchTerms}", "a b")).toBe(
      "https://x.example/a%20b/a%20b"
    );
  });
});

const repoFile = (path: string) =>
  readFileSync(new URL(`../../../../../${path}`, import.meta.url), "utf8");

describe("client pickers list the catalog", () => {
  it("the Tauri schema offers every engine id with its name", () => {
    // Whitespace-free: the formatter may break a long entry over several lines.
    const schema = repoFile("apps/tauri-gui/src/features/settings/settings-schema.ts").replace(
      /\s+/g,
      ""
    );
    for (const engine of BROWSER_SEARCH_ENGINES) {
      const label = engine.id === "custom" ? "" : `,"${engine.name.replace(/\s+/g, "")}"`;
      expect(schema, engine.id).toContain(`["${engine.id}"${label}`);
    }
  });

  it("the Mac settings offer every engine id with its name", () => {
    const view = repoFile(
      "packages/swift-gui/Mokun/Views/Settings/SettingsView+KnowledgeWeb.swift"
    );
    for (const engine of BROWSER_SEARCH_ENGINES) {
      if (engine.id === "custom") {
        expect(view, engine.id).toContain(`(value: "${engine.id}"`);
        continue;
      }
      // The Mac wraps picker labels for the String Catalog; the brand name is the key.
      const literal = `(value: "${engine.id}", label: "${engine.name}"`;
      const catalogued = `(value: "${engine.id}", label: String(localized: "${engine.name}")`;
      expect(view.includes(literal) || view.includes(catalogued), engine.id).toBe(true);
    }
  });
});
