// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { AgentsApi } from "../application/agents-api.js";
import type { ChatStore } from "../application/chat-store.js";
import { useAgentTemplates } from "./use-agent-templates.js";

describe("useAgentTemplates", () => {
  it("reads empty after a failure and asks again when the agent status moves", async () => {
    const templates = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: "offline" })
      .mockResolvedValue({ ok: true, value: [] });
    const api = { templates } as unknown as AgentsApi;
    const store = { executeRaw: vi.fn() } as unknown as ChatStore;
    const { result, rerender } = renderHook(
      ({ status }: { status: number }) => useAgentTemplates(api, store, true, true, status),
      { initialProps: { status: 1 } }
    );
    await act(async () => {});
    expect(result.current.list).toEqual([]);
    expect(templates).toHaveBeenCalledTimes(1);
    rerender({ status: 2 });
    await act(async () => {});
    expect(templates).toHaveBeenCalledTimes(2);
    // Answered: further status ticks do not ask again.
    rerender({ status: 3 });
    await act(async () => {});
    expect(templates).toHaveBeenCalledTimes(2);
  });
});
