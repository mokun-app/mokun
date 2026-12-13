// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { richCopyHtml, writeRichClipboard } from "./rich-copy.js";

afterEach(() => vi.unstubAllGlobals());

describe("richCopyHtml", () => {
  it("renders headings, lists and tables as styled HTML a document can take", async () => {
    const html = await richCopyHtml(
      "# Plan\n\n- one\n- **two**\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n`x` and [site](https://example.org)"
    );
    expect(html).toContain("<h1");
    expect(html).toContain("<li");
    expect(html).toContain("<strong>two</strong>");
    expect(html).toMatch(/<table[^>]*border-collapse:collapse/);
    expect(html).toMatch(/<td[^>]*border:1px solid silver/);
    expect(html).toContain('<a href="https://example.org">site</a>');
    expect(html).not.toContain("|---|");
  });

  it("keeps raw HTML inert and drops unsafe links", async () => {
    const html = await richCopyHtml("<script>alert(1)</script>\n\n[x](javascript:void)");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("javascript:");
  });
});

describe("writeRichClipboard", () => {
  it("writes HTML and the markdown source in one clipboard item", async () => {
    const write = vi.fn(() => Promise.resolve());
    const items: Array<Record<string, Blob>> = [];
    vi.stubGlobal(
      "ClipboardItem",
      class {
        constructor(data: Record<string, Blob>) {
          items.push(data);
        }
      }
    );
    vi.stubGlobal("navigator", { clipboard: { write, writeText: vi.fn() } });
    await writeRichClipboard("**hi**");
    expect(write).toHaveBeenCalledOnce();
    expect(await items[0]!["text/plain"]!.text()).toBe("**hi**");
    expect(await items[0]!["text/html"]!.text()).toContain("<strong>hi</strong>");
  });

  it("falls back to plain text without rich clipboard items, and rejects when refused", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("ClipboardItem", undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await writeRichClipboard("plain");
    expect(writeText).toHaveBeenCalledWith("plain");
    vi.stubGlobal("navigator", { clipboard: { writeText: () => Promise.reject(new Error("no")) } });
    await expect(writeRichClipboard("x")).rejects.toThrow("no");
  });
});
