import { describe, expect, it } from "vitest";

import { looksLikeJsShell, looksLikeThinMarkdown } from "./web-search-page-fetch.js";

const SHELL_HTML = `<html>${"<script>x</script>".repeat(2_000)}</html>`;

describe("thin page detection", () => {
  it.each([
    ["Latin", "word ".repeat(160)],
    ["Cyrillic", "слово ".repeat(160)],
    ["CJK", "文字内容".repeat(160)],
    ["Arabic", "كلمة ".repeat(160)]
  ])("counts a page of real %s text as content, not as a shell", (_script, text) => {
    expect(looksLikeJsShell(SHELL_HTML, text)).toBe(false);
    expect(looksLikeThinMarkdown(SHELL_HTML, text)).toBe(false);
  });

  it("flags an almost empty conversion in any script", () => {
    for (const text of ["menu", "меню", "目录", "قائمة"]) {
      expect(looksLikeJsShell(SHELL_HTML, text)).toBe(true);
      expect(looksLikeThinMarkdown(SHELL_HTML, text)).toBe(true);
    }
  });

  it("does not call a short but dense CJK page thin", () => {
    const text = "データベース設計の基本原則".repeat(40);
    expect(text.length).toBeLessThan(700);
    expect(looksLikeThinMarkdown(SHELL_HTML, text)).toBe(false);
  });
});
