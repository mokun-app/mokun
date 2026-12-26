import { afterEach, describe, expect, it, vi } from "vitest";
import type { Page } from "playwright";
import { DEFAULT_MAX_CONTEXT_TOKENS } from "@mokun/core";
import { runWithToolContextBudget } from "../../utils/tool-call-context.js";
import { capText, conciseError, keyChord, pageSnapshot, pageText } from "./browser-pane-actions.js";
import { BROWSER_PANE_WATCH_GRACE_MS } from "./browser-pane-types.js";
import { BrowserPaneHost } from "./browser-pane-host.js";
import { clampBrowserPaneDisplay } from "./browser-pane-display.js";

describe("BrowserPaneHost without a page", () => {
  it("reports no state and no frames, and never launches for page actions", async () => {
    const onStateChange = vi.fn();
    const host = new BrowserPaneHost({ onStateChange });
    expect(host.isOpen()).toBe(false);
    expect(host.state()).toBeNull();
    expect(await host.nextFrame(0)).toBeNull();
    const click = await host.agent.click({ role: "button", name: "Go" });
    expect(click).toMatchObject({ ok: false, url: "", title: "" });
    expect(click.error).toMatch(/No page is open/);
    expect((await host.back("user")).ok).toBe(false);
    await expect(host.agent.snapshot()).rejects.toThrow(/No page is open/);
    await expect(host.agent.readText()).rejects.toThrow(/No page is open/);
    await expect(host.agent.screenshot()).rejects.toThrow(/No page is open/);
    await host.userInput({ kind: "click", x: 1, y: 1 });
    expect(host.isOpen()).toBe(false);
    await host.dispose();
  });

  it("rejects a disallowed URL before launching Chromium", async () => {
    const host = new BrowserPaneHost();
    const result = await host.navigate("javascript:alert(1)", "agent");
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/http and https/);
    // A local file outside the agent's granted roots is refused the same way.
    const file = await host.navigate("file:///etc/hosts", "agent");
    expect(file.ok).toBe(false);
    expect(file.error).toMatch(/not a file in the workspace or a granted folder/);
    expect(host.isOpen()).toBe(false);
    await host.dispose();
  });

  it("refuses to start after dispose", async () => {
    const host = new BrowserPaneHost();
    await host.dispose();
    const result = await host.navigate("http://localhost:3000", "user");
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/shut down/);
  });

  it("stores a resize for the next launch and notifies", async () => {
    const onStateChange = vi.fn();
    const host = new BrowserPaneHost({ onStateChange });
    await host.resize({ width: 900, height: 600 });
    expect(onStateChange).toHaveBeenCalled();
    await host.dispose();
  });
});

describe("workflow recording", () => {
  it("buffers steps while recording and hands them back on stop", async () => {
    const host = new BrowserPaneHost();
    expect(host.recorder.isActive()).toBe(false);
    host.recorder.add({ action: "reload", args: {} });
    host.recorder.start("Flow");
    expect(host.recorder.isActive()).toBe(true);
    host.recorder.add({ action: "navigate", args: { url: "https://a.test" } });
    expect(host.recorder.stop()).toEqual({
      name: "Flow",
      steps: [{ action: "navigate", args: { url: "https://a.test" } }]
    });
    expect(host.recorder.isActive()).toBe(false);
    expect(host.recorder.stop()).toBeNull();
    await host.dispose();
  });
});

describe("clampBrowserPaneDisplay", () => {
  it("clamps sizes and scale", () => {
    expect(clampBrowserPaneDisplay({ width: 50, height: 9_000, deviceScaleFactor: 8 })).toEqual({
      viewport: { width: 200, height: 4_000 },
      deviceScaleFactor: 2
    });
    expect(clampBrowserPaneDisplay({ width: Number.NaN, height: 700.6 })).toEqual({
      viewport: { width: 1280, height: 701 },
      deviceScaleFactor: 1
    });
  });
});

describe("action helpers", () => {
  it("builds key chords", () => {
    expect(keyChord("a", ["meta", "Shift", "meta"])).toBe("Meta+Shift+a");
    expect(keyChord("Enter", undefined)).toBe("Enter");
  });

  it("caps text and trims Playwright call logs", () => {
    expect(capText("abcdef", 3)).toEqual({ text: "abc", truncated: true });
    expect(capText("abc", 3)).toEqual({ text: "abc", truncated: false });
    const family = "👨‍👩‍👧";
    expect(capText(`${family}${family}`, 7)).toEqual({
      text: family,
      truncated: true
    });
    // A budget in Latin-character equivalents: each Japanese character costs 3.
    expect(capText("日本語のページ", 9).text).toBe("日本語");
    expect(capText("日本語のページ", 3).text).toBe("日");
    expect(
      conciseError(new Error("locator.click: Timeout 5000ms exceeded.\nCall log:\n  - waiting"))
    ).toBe("Timeout 5000ms exceeded.");
  });
});

describe("BrowserPaneHost element picking without a page", () => {
  it("refuses to pick and never launches Chromium", async () => {
    const host = new BrowserPaneHost();
    expect((await host.setPicking(true)).ok).toBe(false);
    expect((await host.setPicking(false)).ok).toBe(true);
    expect(await host.pickElementAt(10, 10)).toMatchObject({ ok: false });
    expect(host.isOpen()).toBe(false);
    await host.dispose();
  });
});

describe("BrowserPaneHost watching", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is watched while a client polls frames and for the grace period after", async () => {
    vi.useFakeTimers();
    const host = new BrowserPaneHost();
    expect(host.isWatched()).toBe(false);
    const poll = host.nextFrame(0, { waitMs: 1_000 });
    expect(host.isWatched()).toBe(true);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await poll).toBeNull();
    // The client re-asks within the grace period: still watched.
    await vi.advanceTimersByTimeAsync(BROWSER_PANE_WATCH_GRACE_MS - 100);
    void host.nextFrame(0);
    expect(host.isWatched()).toBe(true);
    // It stopped asking (quit, crash, chat switch): unwatched without a message.
    await vi.advanceTimersByTimeAsync(BROWSER_PANE_WATCH_GRACE_MS);
    expect(host.isWatched()).toBe(false);
    await host.dispose();
  });

  it("an abandoned poll ends the watch like an answered one", async () => {
    vi.useFakeTimers();
    const host = new BrowserPaneHost();
    const controller = new AbortController();
    const poll = host.nextFrame(0, { waitMs: 5_000, signal: controller.signal });
    controller.abort();
    expect(await poll).toBeNull();
    await vi.advanceTimersByTimeAsync(BROWSER_PANE_WATCH_GRACE_MS);
    expect(host.isWatched()).toBe(false);
    await host.dispose();
  });
});

/** A page whose body holds `body` text; the aria snapshot is the same text. */
function pageWithBody(body: string): Page {
  const locator = { ariaSnapshot: async () => body, innerText: async () => body };
  const main = { evaluate: async () => body, name: () => "", url: () => "about:blank" };
  return {
    locator: () => locator,
    mainFrame: () => main,
    frames: () => [main]
  } as unknown as Page;
}

describe("page text budgets", () => {
  const body = "Row of invented panel readings.\n".repeat(5_000);
  const atWindow = <T>(tokens: number | undefined, fn: () => Promise<T>) =>
    tokens === undefined ? fn() : runWithToolContextBudget(tokens, fn);

  it("keeps the default-window limits for Latin text", async () => {
    const snapshot = await atWindow(DEFAULT_MAX_CONTEXT_TOKENS, () =>
      pageSnapshot(pageWithBody(body))
    );
    expect(snapshot.truncated).toBe(true);
    expect(snapshot.snapshot).toContain("truncated at 6000 chars");
    const text = await atWindow(undefined, () => pageText(pageWithBody(body), undefined));
    expect(text.truncated).toBe(true);
    expect(text.text).toHaveLength(6_000);
    const asked = await atWindow(undefined, () => pageText(pageWithBody(body), 1_000_000));
    expect(asked.text).toHaveLength(40_000);
  });

  it("scales the snapshot, default read and read ceiling with the live window", async () => {
    const doubled = DEFAULT_MAX_CONTEXT_TOKENS * 2;
    const halved = DEFAULT_MAX_CONTEXT_TOKENS / 2;
    expect((await atWindow(doubled, () => pageSnapshot(pageWithBody(body)))).snapshot).toContain(
      "truncated at 12000 chars"
    );
    expect(
      (await atWindow(doubled, () => pageText(pageWithBody(body), undefined))).text
    ).toHaveLength(12_000);
    expect(
      (await atWindow(doubled, () => pageText(pageWithBody(body), 1_000_000))).text
    ).toHaveLength(80_000);
    expect(
      (await atWindow(halved, () => pageText(pageWithBody(body), undefined))).text
    ).toHaveLength(3_000);
    expect(
      (await atWindow(halved, () => pageText(pageWithBody(body), 1_000_000))).text
    ).toHaveLength(20_000);
  });

  it("an explicit smaller request still wins and Japanese pages fill the same token budget", async () => {
    const small = await atWindow(undefined, () => pageText(pageWithBody(body), 500));
    expect(small.text).toHaveLength(500);
    const japanese = "太陽光パネルの発電量を測定した".repeat(2_000);
    const read = await atWindow(undefined, () => pageText(pageWithBody(japanese), undefined));
    expect(read.text).toHaveLength(2_000);
  });
});
