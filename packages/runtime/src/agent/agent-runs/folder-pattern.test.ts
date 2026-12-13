import { describe, expect, it } from "vitest";

import { folderTriggerMatcher } from "./folder-pattern.js";

describe("folderTriggerMatcher", () => {
  it("takes every visible file in the folder when there is no pattern", () => {
    const match = folderTriggerMatcher({});
    expect(match("Invoice 7.pdf")).toBe(true);
    expect(match(".hidden")).toBe(false);
    expect(match("sub/a.txt")).toBe(false);
  });

  it("matches the file name case-insensitively", () => {
    const match = folderTriggerMatcher({ pattern: "*.pdf" });
    expect(match("scan.PDF")).toBe(true);
    expect(match("scan.png")).toBe(false);
  });

  it("looks into subfolders only when recursive", () => {
    const flat = folderTriggerMatcher({ pattern: "*.pdf", recursive: false });
    const deep = folderTriggerMatcher({ pattern: "*.pdf", recursive: true });
    expect(flat("2026/scan.pdf")).toBe(false);
    expect(deep("2026/scan.pdf")).toBe(true);
    expect(deep("2026/.cache/scan.pdf")).toBe(false);
  });

  it("honours a pattern that names a folder", () => {
    const match = folderTriggerMatcher({ pattern: "reports/*.csv", recursive: true });
    expect(match("reports/q1.csv")).toBe(true);
    expect(match("other/q1.csv")).toBe(false);
  });

  it("reads an extglob as plain text, so a crafted pattern cannot stall the watcher", () => {
    const match = folderTriggerMatcher({ pattern: "+(*a)" });
    const started = performance.now();
    expect(match(`${"a".repeat(40)}b`)).toBe(false);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
