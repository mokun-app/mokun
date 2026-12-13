import { describe, expect, it, vi } from "vitest";
import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import { boundedRunner, createDesignBoardPages, splitBoardPage } from "./design-board-pages.js";

const HOME = "chat-1/artifacts/shop/home.html";

const ok = (jpegBase64: unknown): ExecuteOutcome => ({
  kind: "ok",
  id: "1",
  result: { success: true, jpegBase64 }
});

describe("splitBoardPage", () => {
  it("splits the chat id from the page path at the first slash", () => {
    expect(splitBoardPage(HOME)).toEqual({ sessionId: "chat-1", path: "artifacts/shop/home.html" });
    expect(splitBoardPage("chat-1")).toBeNull();
    expect(splitBoardPage("chat-1/")).toBeNull();
    expect(splitBoardPage("/artifacts/a.html")).toBeNull();
  });
});

describe("design board pages", () => {
  it("asks the runtime with the chat, path and device, and returns a data URL", async () => {
    const execute = vi.fn(async () => ok("QUJD"));
    const pages = createDesignBoardPages({
      execute,
      versionOf: () => 1,
      onFocus: vi.fn(),
      onHide: vi.fn()
    });
    expect(await pages.thumbnail(HOME, "phone")).toBe("data:image/jpeg;base64,QUJD");
    expect(execute).toHaveBeenCalledWith("getDesignPageThumbnail", {
      sessionId: "chat-1",
      path: "artifacts/shop/home.html",
      device: "phone"
    });
    await pages.thumbnail(HOME, undefined);
    expect(execute).toHaveBeenLastCalledWith("getDesignPageThumbnail", {
      sessionId: "chat-1",
      path: "artifacts/shop/home.html"
    });
  });

  it("renders an unchanged page once and a rewritten page again", async () => {
    let version = 1;
    const execute = vi.fn(async () => ok("QUJD"));
    const pages = createDesignBoardPages({
      execute,
      versionOf: () => version,
      onFocus: vi.fn(),
      onHide: vi.fn()
    });
    await pages.thumbnail(HOME, undefined);
    await pages.thumbnail(HOME, undefined);
    expect(execute).toHaveBeenCalledTimes(1);
    version = 2;
    await pages.thumbnail(HOME, undefined);
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it("does not remember a failed render, nor cache a page of unknown version", async () => {
    const execute = vi
      .fn<() => Promise<ExecuteOutcome>>()
      .mockResolvedValueOnce(ok(null))
      .mockResolvedValue(ok("QUJD"));
    const pages = createDesignBoardPages({
      execute,
      versionOf: () => 1,
      onFocus: vi.fn(),
      onHide: vi.fn()
    });
    expect(await pages.thumbnail(HOME, undefined)).toBeNull();
    expect(await pages.thumbnail(HOME, undefined)).toContain("QUJD");
    const unknown = createDesignBoardPages({
      execute,
      versionOf: () => undefined,
      onFocus: vi.fn(),
      onHide: vi.fn()
    });
    await unknown.thumbnail(HOME, undefined);
    await unknown.thumbnail(HOME, undefined);
    expect(execute).toHaveBeenCalledTimes(4);
  });

  it("tells every subscribed board when the pages changed, until it unsubscribes", () => {
    const pages = createDesignBoardPages({
      execute: vi.fn(),
      versionOf: () => 1,
      onFocus: vi.fn(),
      onHide: vi.fn()
    });
    const first = vi.fn();
    const second = vi.fn();
    const stop = pages.subscribe(first);
    pages.subscribe(second);
    pages.changed();
    stop();
    pages.changed();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
  });

  it("hands the page zoomed into, with its tile, to the Design tab", () => {
    const onFocus = vi.fn();
    const onHide = vi.fn();
    const pages = createDesignBoardPages({ execute: vi.fn(), versionOf: () => 1, onFocus, onHide });
    const tile = { x: 1, y: 2, width: 3, height: 4 };
    pages.focus(HOME, "tablet", tile);
    expect(onFocus).toHaveBeenCalledWith(HOME, "tablet", tile);
    pages.hide(HOME);
    expect(onHide).toHaveBeenCalledWith(HOME);
  });
});

describe("boundedRunner", () => {
  it("runs at most the limit at once and lets the rest wait their turn", async () => {
    const run = boundedRunner(2);
    let running = 0;
    let peak = 0;
    await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        run(async () => {
          running += 1;
          peak = Math.max(peak, running);
          await new Promise((resolve) => setTimeout(resolve, 1));
          running -= 1;
          if (n === 2) throw new Error("no picture");
        }).catch(() => undefined)
      )
    );
    expect(peak).toBe(2);
    expect(running).toBe(0);
  });
});
