// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { AgentDraftView } from "../../domain/agent-draft-view.js";
import { useDraftFlow, type DraftFlowInput } from "./use-draft-flow.js";

const draft: AgentDraftView = {
  title: "Digest",
  name: "digest",
  description: "d",
  prompt: "Summarize.",
  triggers: [],
  tools: [],
  grants: [],
  notifyMode: "always",
  warnings: []
};

function setup(overrides: Partial<DraftFlowInput["services"]> = {}) {
  const input: DraftFlowInput = {
    services: {
      draftFromText: vi.fn().mockResolvedValue(draft),
      previewTrigger: vi.fn().mockResolvedValue(null),
      describeGrants: vi.fn().mockResolvedValue(null),
      suggestName: vi.fn().mockResolvedValue({ name: "digest", valid: true, reason: null }),
      ...overrides
    },
    home: undefined,
    onEdit: vi.fn(),
    onFallback: vi.fn(),
    onCreate: vi.fn().mockResolvedValue(null)
  };
  return input;
}

describe("useDraftFlow", () => {
  it("asks the runtime for a handle when the model proposed none, and creates with it", async () => {
    const unnamed = { ...draft, name: "" };
    const input = setup({
      draftFromText: vi.fn().mockResolvedValue(unnamed),
      suggestName: vi.fn().mockResolvedValue({ name: "digest-2", valid: true, reason: null })
    });
    const { result } = renderHook(() => useDraftFlow(input));
    await act(async () => {
      result.current.submit("daily digest");
    });
    expect(input.services.suggestName).toHaveBeenCalledWith("Digest", undefined, undefined);
    expect(result.current.pending?.view.handle).toBe("digest-2");
    expect(result.current.pending?.creatable?.handle).toBe("digest-2");
  });

  it("has the runtime check the model's name, and leaves the handle to the editor when it cannot answer", async () => {
    const named = setup({
      suggestName: vi.fn().mockResolvedValue({ name: "digest-2", valid: false, reason: "taken" })
    });
    const first = renderHook(() => useDraftFlow(named));
    await act(async () => {
      first.result.current.submit("daily digest");
    });
    expect(named.services.suggestName).toHaveBeenCalledWith("Digest", "digest", undefined);
    expect(first.result.current.pending?.view.handle).toBe("digest-2");

    const unnamed = setup({
      draftFromText: vi.fn().mockResolvedValue({ ...draft, name: "" }),
      suggestName: vi.fn().mockResolvedValue(null)
    });
    const second = renderHook(() => useDraftFlow(unnamed));
    await act(async () => {
      second.result.current.submit("daily digest");
    });
    expect(second.result.current.pending?.view.handle).toBe("");
    expect(second.result.current.pending?.creatable).toBeNull();
  });

  it("does not stay busy when the lookup throws, and says why", async () => {
    const input = setup({ describeGrants: vi.fn().mockRejectedValue(new Error("offline")) });
    const { result } = renderHook(() => useDraftFlow(input));
    await act(async () => {
      result.current.submit("daily digest");
    });
    expect(result.current.drafting).toBe(false);
    expect(result.current.error).toBe("offline");
    expect(result.current.pending).toBeNull();
  });

  it("takes one description at a time", async () => {
    const input = setup();
    const { result } = renderHook(() => useDraftFlow(input));
    await act(async () => {
      result.current.submit("one");
      result.current.submit("two");
    });
    expect(input.services.draftFromText).toHaveBeenCalledTimes(1);
  });

  it("drops an answer that arrives after the card was dismissed", async () => {
    let answer: (value: AgentDraftView) => void = () => {};
    const input = setup({
      draftFromText: vi.fn(() => new Promise<AgentDraftView>((resolve) => (answer = resolve)))
    });
    const { result } = renderHook(() => useDraftFlow(input));
    act(() => result.current.submit("slow"));
    expect(result.current.drafting).toBe(true);
    act(() => result.current.dismiss());
    expect(result.current.drafting).toBe(false);
    await act(async () => {
      answer(draft);
    });
    expect(result.current.pending).toBeNull();
    expect(input.onFallback).not.toHaveBeenCalled();
  });

  it("creates once, and recovers when the save throws", async () => {
    const input = setup();
    vi.mocked(input.onCreate).mockRejectedValueOnce(new Error("disk full"));
    const { result } = renderHook(() => useDraftFlow(input));
    await act(async () => {
      result.current.submit("daily digest");
    });
    expect(result.current.pending?.creatable).not.toBeNull();
    await act(async () => {
      result.current.create();
      result.current.create();
    });
    expect(input.onCreate).toHaveBeenCalledTimes(1);
    expect(result.current.creating).toBe(false);
    expect(result.current.error).toBe("disk full");
    expect(result.current.pending).not.toBeNull();
  });

  it("hands the simulate choice to the creator", async () => {
    const input = setup();
    const { result } = renderHook(() => useDraftFlow(input));
    await act(async () => {
      result.current.submit("daily digest");
    });
    await act(async () => {
      result.current.create(true);
    });
    expect(input.onCreate).toHaveBeenCalledWith(expect.anything(), true);
  });
});
