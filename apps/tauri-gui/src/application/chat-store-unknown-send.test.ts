import { afterEach, describe, expect, it, vi } from "vitest";
import { ACTION_REQUEST_TIMEOUT_MS } from "../infrastructure/runtime/runtime-client.js";
import { ChatStore } from "./chat-store.js";

function scriptedStore(outcomes: Array<"timeout" | "ok" | "rejected">): {
  store: ChatStore;
  ids: string[];
} {
  const ids: string[] = [];
  const store = new ChatStore({
    connect: async () => ({
      connectionId: "conn-1",
      runtimeInstanceId: "rt-1",
      buildHash: "abc",
      protocolVersion: 1,
      ownership: "owned"
    }),
    execute: async (_cid, request) => {
      const params = request.params as { clientMessageId: string };
      ids.push(params.clientMessageId);
      const next = outcomes.shift() ?? "ok";
      if (next === "timeout") return { ok: false, body: null, transportError: "timed out" };
      const result = next === "ok" ? { success: true } : { success: false, reason: "busy" };
      return { ok: true, body: { id: request.id, result } };
    },
    disconnect: async () => {}
  });
  return { store, ids };
}

describe("ChatStore sendMessage with an unknown outcome", () => {
  it("repeats the clientMessageId for an identical resend until the send settles", async () => {
    const { store, ids } = scriptedStore(["timeout", "timeout", "ok", "ok"]);
    await store.connect("/tmp/ws", "chat");
    expect((await store.sendMessage("hello")).ok).toBe(false);
    expect((await store.sendMessage("hello")).ok).toBe(false);
    expect((await store.sendMessage("hello")).ok).toBe(true);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).toBe(ids[0]);
    // Settled: the next send of the same text is a new message.
    await store.sendMessage("hello");
    expect(ids[3]).not.toBe(ids[0]);
  });

  it("uses a fresh id for different text and after a definite rejection", async () => {
    const { store, ids } = scriptedStore(["timeout", "ok", "timeout", "rejected", "ok"]);
    await store.connect("/tmp/ws", "chat");
    await store.sendMessage("first");
    await store.sendMessage("second");
    expect(ids[1]).not.toBe(ids[0]);
    await store.sendMessage("third");
    await store.sendMessage("third");
    await store.sendMessage("third");
    expect(ids[3]).toBe(ids[2]);
    expect(ids[4]).not.toBe(ids[2]);
  });

  afterEach(() => vi.useRealTimers());

  it("starts a new message once a newer user row shows the first one arrived", async () => {
    const { store, ids } = scriptedStore(["timeout", "ok"]);
    await store.connect("/tmp/ws", "chat");
    const emit = (messages: unknown[], index: number): void =>
      (store as unknown as { onStreamEvent: (e: unknown) => void }).onStreamEvent({
        connectionId: "conn-1",
        deliveryIndex: index,
        kind: "state",
        data: {
          runtimeInstanceId: "rt-1",
          sessionId: "s1",
          messages,
          liveTurnPresentation: null,
          streamingText: null,
          streamingReasoning: null,
          generating: false,
          transcriptOlderAvailable: false
        }
      });
    emit([{ id: "u1", order: 1, role: "user" }], 0);
    await store.sendMessage("continue");
    emit(
      [
        { id: "u1", order: 1, role: "user" },
        { id: "u2", order: 2, role: "user" }
      ],
      1
    );
    await store.sendMessage("continue");
    expect(ids[1]).not.toBe(ids[0]);
  });

  it("starts a new message once the transport's own timeout has passed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { store, ids } = scriptedStore(["timeout", "ok"]);
    await store.connect("/tmp/ws", "chat");
    await store.sendMessage("continue");
    vi.advanceTimersByTime(ACTION_REQUEST_TIMEOUT_MS + 1);
    await store.sendMessage("continue");
    expect(ids[1]).not.toBe(ids[0]);
  });
});
