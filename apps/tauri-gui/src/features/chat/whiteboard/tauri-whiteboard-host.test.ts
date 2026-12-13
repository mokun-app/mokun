import { describe, expect, it, vi } from "vitest";
import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import { normalizeWhiteboardSpec } from "@mokun/runtime/whiteboard-editor";
import { TauriWhiteboardHost, type WhiteboardHostDeps } from "./tauri-whiteboard-host.js";

const board = normalizeWhiteboardSpec({
  title: "Retro",
  frames: [{ id: "f1", name: "Ideas", elements: [{ sticky: "One" }] }]
}).spec;

function deps(
  results: Record<string, unknown[]>
): WhiteboardHostDeps & { calls: Array<[string, Record<string, unknown>]> } {
  const calls: Array<[string, Record<string, unknown>]> = [];
  return {
    calls,
    execute: vi.fn(
      async (method: string, params: Record<string, unknown>): Promise<ExecuteOutcome> => {
        calls.push([method, params]);
        const next = results[method]?.shift() ?? { success: false };
        return { kind: "ok", id: "1", result: next };
      }
    ),
    sendMessage: vi.fn(async () => ({ ok: true, queued: false })),
    reveal: vi.fn(async () => undefined),
    openExternal: vi.fn(async () => undefined)
  };
}

describe("Tauri whiteboard host", () => {
  it("saves from the base revision and surfaces a conflict with the newer board", async () => {
    const fake = deps({
      saveWhiteboard: [
        { success: true, revision: "r2" },
        { success: false, conflict: true, revision: "r3", spec: board }
      ]
    });
    const host = new TauriWhiteboardHost(
      fake,
      { path: "artifacts/retro/index.html", sessionId: "s1" },
      "r1"
    );
    expect(await host.save(board, "r1")).toEqual({ ok: true, revision: "r2" });
    expect(fake.calls[0]).toEqual([
      "saveWhiteboard",
      { path: "artifacts/retro/index.html", sessionId: "s1", spec: board, baseRevision: "r1" }
    ]);
    const conflict = await host.save(board, "r2");
    expect(conflict).toMatchObject({ ok: false, conflict: true, revision: "r3" });
  });

  it("writes exports next to the board and reveals them", async () => {
    const fake = deps({
      exportWhiteboard: [{ success: true, path: "artifacts/retro/exports/retro.png" }]
    });
    const host = new TauriWhiteboardHost(
      fake,
      { path: "artifacts/retro/index.html", sessionId: null },
      undefined
    );
    const result = await host.exportFile({
      name: "retro.png",
      mime: "image/png",
      data: "iVBOR",
      encoding: "base64"
    });
    expect(result).toEqual({ ok: true, message: "Saved retro.png next to the board" });
    expect(fake.reveal).toHaveBeenCalledWith("artifacts/retro/exports/retro.png");
    expect(fake.calls[0]?.[1]).toMatchObject({ name: "retro.png", encoding: "base64" });
  });

  it("polls the revision and only reports real changes", async () => {
    vi.useFakeTimers();
    try {
      const fake = deps({
        loadWhiteboard: [
          { success: true, unchanged: true },
          { success: true, spec: board, revision: "r9" }
        ]
      });
      const host = new TauriWhiteboardHost(
        fake,
        { path: "artifacts/retro/index.html", sessionId: "s1" },
        "r1",
        100
      );
      const listener = vi.fn();
      const stop = host.onExternalChange(listener);
      await vi.advanceTimersByTimeAsync(100);
      expect(listener).not.toHaveBeenCalled();
      expect(fake.calls[0]?.[1]).toMatchObject({ ifRevisionNot: "r1" });
      await vi.advanceTimersByTimeAsync(100);
      expect(listener).toHaveBeenCalledTimes(1);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends comments to the chat", async () => {
    const fake = deps({});
    const host = new TauriWhiteboardHost(fake, { path: "a.html", sessionId: "s1" }, undefined);
    expect(await host.sendToChat("Comments…")).toBe(true);
    expect(fake.sendMessage).toHaveBeenCalledWith("Comments…");
  });

  it("offers page hooks only to a board of design pages", () => {
    const plain = new TauriWhiteboardHost(deps({}), { path: "a.html", sessionId: null }, undefined);
    expect(plain.pageThumbnail).toBeUndefined();
    expect(plain.focusPage).toBeUndefined();
    expect(plain.hidePage).toBeUndefined();
    const pages = {
      thumbnail: vi.fn(async () => "data:img"),
      subscribe: vi.fn(() => () => undefined),
      focus: vi.fn(),
      hide: vi.fn()
    };
    const host = new TauriWhiteboardHost(
      deps({}),
      { path: "b.html", sessionId: "s1" },
      undefined,
      100,
      pages
    );
    void host.pageThumbnail?.("s1/artifacts/a/a.html", "phone");
    host.onPagesChanged?.(() => undefined);
    const rect = { x: 1, y: 2, width: 3, height: 4 };
    host.focusPage?.("s1/artifacts/a/a.html", "phone", rect);
    expect(pages.thumbnail).toHaveBeenCalledWith("s1/artifacts/a/a.html", "phone");
    expect(pages.subscribe).toHaveBeenCalledOnce();
    expect(pages.focus).toHaveBeenCalledWith("s1/artifacts/a/a.html", "phone", rect);
    host.hidePage?.("s1/artifacts/a/a.html");
    expect(pages.hide).toHaveBeenCalledWith("s1/artifacts/a/a.html");
    expect(host.hidePageLabel).toBe("Hide from board");
  });
});
