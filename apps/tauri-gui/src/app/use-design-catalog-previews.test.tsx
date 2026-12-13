// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ChatStore } from "../application/chat-store.js";
import type { ShellChatView } from "../application/chat-store-view.js";
import { useDesignCatalogPreviews } from "./use-design-catalog-previews.js";

function setup() {
  const calls: Array<Record<string, unknown>> = [];
  const chatStore = {
    executeRaw: vi.fn(async (_method: string, params: Record<string, unknown>) => {
      calls.push(params);
      const tag = params.system ? `in-${String(params.system)}` : "plain";
      return {
        kind: "ok" as const,
        result: { success: true, jpeg: Buffer.from(tag).toString("base64") }
      };
    })
  } as unknown as ChatStore;
  const view = {
    connection: "ready",
    stream: { connectionId: 1 }
  } as unknown as ShellChatView;
  const hook = renderHook(() => useDesignCatalogPreviews({ chatStore, view, active: true }));
  return { calls, hook };
}

describe("useDesignCatalogPreviews", () => {
  it("asks for a template tile in the chosen system and keeps the plain picture until it arrives", async () => {
    const { calls, hook } = setup();
    hook.result.current.preview.load("template", "landing");
    await waitFor(() =>
      expect(hook.result.current.preview.get("template", "landing")).toBeTruthy()
    );
    const plain = hook.result.current.preview.get("template", "landing");

    hook.result.current.preview.load("template", "landing", "carbon");
    // Until the system's picture is there the tile keeps the plain one.
    expect(hook.result.current.preview.get("template", "landing", "carbon")).toBe(plain);
    await waitFor(() =>
      expect(hook.result.current.preview.get("template", "landing", "carbon")).not.toBe(plain)
    );
    expect(calls).toEqual([
      expect.objectContaining({ kind: "template", id: "landing" }),
      expect.objectContaining({ kind: "template", id: "landing", system: "carbon" })
    ]);
    expect(calls[0]).not.toHaveProperty("system");

    // Asked once per system; a system card is never drawn "in" one.
    hook.result.current.preview.load("template", "landing", "carbon");
    hook.result.current.preview.load("system", "carbon", "carbon");
    await waitFor(() => expect(calls).toHaveLength(3));
    expect(calls[2]).not.toHaveProperty("system");
  });

  it("drops a picture that was requested before its system was forgotten", async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let calls = 0;
    const chatStore = {
      executeRaw: vi.fn(async () => {
        calls += 1;
        const tag = calls === 1 ? "stale" : "fresh";
        if (calls === 1) await gate;
        return {
          kind: "ok" as const,
          result: { success: true, jpeg: Buffer.from(tag).toString("base64") }
        };
      })
    } as unknown as ChatStore;
    const view = { connection: "ready", stream: { connectionId: 1 } } as unknown as ShellChatView;
    const hook = renderHook(() => useDesignCatalogPreviews({ chatStore, view, active: true }));

    hook.result.current.preview.load("system", "carbon");
    hook.result.current.preview.forgetSystem?.("carbon");
    release?.();
    hook.result.current.preview.load("system", "carbon");
    await waitFor(() => expect(hook.result.current.preview.get("system", "carbon")).toBeTruthy());
    await waitFor(() => expect(calls).toBe(2));
    expect(hook.result.current.preview.get("system", "carbon")).toBe(
      `data:image/jpeg;base64,${Buffer.from("fresh").toString("base64")}`
    );
  });
});
