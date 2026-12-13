// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ChatStore } from "./chat-store.js";
import { useChatSelector, useShellView } from "./chat-store-hooks.js";
import { emptySessionSnapshot } from "../test/fixtures/agent-state.js";
import { FakeTransport } from "../test/fake-runtime.js";

async function liveStore(): Promise<{ store: ChatStore; transport: FakeTransport }> {
  const transport = new FakeTransport("hooks-conn");
  const store = new ChatStore(transport);
  await store.connect("/tmp/ws", "code");
  act(() => {
    transport.emit("state", { ...emptySessionSnapshot("s1"), generating: true, streamingText: "" });
  });
  return { store, transport };
}

describe("useShellView", () => {
  it("skips token patches and telemetry scalars, follows shell-visible changes", async () => {
    const { store, transport } = await liveStore();
    let draws = 0;
    const { result } = renderHook(() => {
      draws += 1;
      return useShellView(store);
    });
    const first = result.current;
    expect(first.stream.scalars.generating).toBe(true);
    const settled = draws;

    for (let token = 0; token < 20; token += 1) {
      act(() => {
        transport.emit("statePatch", { streamingTextAppend: "tok", tokensPerSecond: token });
      });
    }
    expect(draws).toBe(settled);
    expect(result.current).toBe(first);

    act(() => {
      transport.emit("statePatch", { generating: false });
    });
    expect(draws).toBe(settled + 1);
    expect(result.current.stream.scalars.generating).toBe(false);
  });
});

describe("useChatSelector", () => {
  it("re-renders only when the selected value changes under isEqual", async () => {
    const { store, transport } = await liveStore();
    let draws = 0;
    const select = (view: ReturnType<ChatStore["getSnapshot"]>): number =>
      view.stream.streamingText?.length ?? 0;
    const { result } = renderHook(() => {
      draws += 1;
      return useChatSelector(store, select);
    });
    expect(result.current).toBe(0);
    const settled = draws;
    act(() => {
      transport.emit("statePatch", { tokensPerSecond: 3 });
    });
    expect(draws).toBe(settled);
    act(() => {
      transport.emit("statePatch", { streamingTextAppend: "abc" });
    });
    expect(result.current).toBe(3);
    expect(draws).toBe(settled + 1);
  });
});
