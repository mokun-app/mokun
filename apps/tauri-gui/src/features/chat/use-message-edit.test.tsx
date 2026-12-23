// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { currentToast, dismissToast } from "../../application/toast-store.js";
import type { MessageActionHandlers } from "./message-row-chrome.js";
import { useMessageEdit } from "./use-message-edit.js";

afterEach(dismissToast);

function setup(overrides: Partial<MessageActionHandlers> = {}) {
  type Seed = { text: string; nonce: number };
  const seeds: Array<Seed | null> = [];
  const setSeed = (update: (prev: Seed | null) => Seed): void => {
    seeds.push(update(seeds.at(-1) ?? null));
  };
  const actions = {
    onCopy: vi.fn(),
    onRegenerate: vi.fn(),
    onEdit: vi.fn(async () => null),
    onRewind: vi.fn(),
    onFork: vi.fn(),
    ...overrides
  } as MessageActionHandlers;
  const onSend = vi.fn(async () => ({ ok: true as const, queued: false as const }));
  const hook = renderHook(() => useMessageEdit({ sessionId: "s1", actions, setSeed }));
  return { hook, seeds, actions, onSend };
}

describe("useMessageEdit", () => {
  it("fills the composer, then resubmits from the message instead of sending anew", async () => {
    const { hook, seeds, actions, onSend } = setup();
    act(() => hook.result.current.actions!.onBeginEdit!("u2", "Second question"));
    expect(seeds.at(-1)?.text).toBe("Second question");
    expect(hook.result.current.editing?.messageId).toBe("u2");
    let result: unknown;
    await act(async () => {
      result = await hook.result.current.wrapSend(onSend)("Edited");
    });
    expect(actions.onEdit).toHaveBeenCalledWith("u2", "Edited");
    expect(onSend).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: true, queued: false });
    expect(hook.result.current.editing).toBeNull();
  });

  it("keeps the draft and reports the reason when the edit is refused", async () => {
    const { hook, onSend } = setup({ onEdit: vi.fn(async () => "not now") });
    act(() => hook.result.current.actions!.onBeginEdit!("u2", "x"));
    let result: unknown;
    await act(async () => {
      result = await hook.result.current.wrapSend(onSend)("y");
    });
    expect(result).toEqual({ ok: false, queued: false, reason: "not now" });
    expect(hook.result.current.editing?.messageId).toBe("u2");
  });

  it("cancels without touching the field, and sends normally outside an edit", async () => {
    const { hook, seeds, onSend } = setup();
    await act(async () => {
      await hook.result.current.wrapSend(onSend)("plain");
    });
    expect(onSend).toHaveBeenCalledWith("plain");
    act(() => hook.result.current.actions!.onBeginEdit!("u2", "x"));
    act(() => hook.result.current.editing!.onCancel());
    expect(hook.result.current.editing).toBeNull();
    expect(seeds.map((seed) => seed?.text)).toEqual(["x"]);
  });

  it("refuses to start an edit while a run is generating", () => {
    const { hook } = setup({ generating: true });
    act(() => hook.result.current.actions!.onBeginEdit!("u2", "x"));
    expect(hook.result.current.editing).toBeNull();
    expect(currentToast()?.text).toMatch(/Stop generation/);
  });
});
