import { describe, expect, it, vi } from "vitest";
import { ChatStore, selectGenerating, selectMessages } from "./chat-store.js";
import type { DetailFetcher } from "./chat-store.js";
import type { TransportAdapter } from "../infrastructure/runtime/runtime-client.js";
import type {
  IpcRequest,
  RuntimeConnectionInfo,
  RuntimeStreamEvent
} from "@mokun/runtime/ipc/browser";

function info(connectionId = "conn-1"): RuntimeConnectionInfo {
  return {
    connectionId,
    runtimeInstanceId: "rt-1",
    buildHash: "abc",
    protocolVersion: 1,
    ownership: "owned"
  };
}

interface Harness {
  store: ChatStore;
  emit: (event: RuntimeStreamEvent) => void;
  transport: TransportAdapter;
}

function harness(connectionId = "conn-1"): Harness {
  const capturing: TransportAdapter = {
    connect: async () => info(connectionId),
    execute: async (_cid, request) => ({
      ok: true,
      body: { id: request.id, result: { success: true } }
    }),
    disconnect: async () => {}
  };
  const store = new ChatStore(capturing);
  type PrivateStore = { onStreamEvent: (e: RuntimeStreamEvent) => void };
  return {
    store,
    transport: capturing,
    // Deliver fully-stamped frames the way the native bridge would.
    emit: (event) => (store as unknown as PrivateStore).onStreamEvent(event)
  };
}

function stateEvent(
  deliveryIndex: number,
  data: Record<string, unknown>,
  connectionId = "conn-1"
): RuntimeStreamEvent {
  return { connectionId, deliveryIndex, kind: "state", data };
}

function snapshotData(sessionId = "s1", messages: unknown[] = []): Record<string, unknown> {
  return {
    runtimeInstanceId: "rt-1",
    sessionId,
    messages,
    liveTurnPresentation: null,
    streamingText: null,
    streamingReasoning: null,
    generating: false,
    transcriptOlderAvailable: false
  };
}

function turnFetcher(seen: string[]): DetailFetcher {
  return async (method, params) => {
    const turnId = params["turnId"] as string;
    seen.push(`${method}:${turnId}`);
    return {
      ok: true,
      result: {
        success: true,
        turn: {
          turnId,
          assistantMessageId: `assistant-${turnId}`,
          turnPresentation: { turnId, startedAt: 1, steps: [] }
        }
      }
    };
  };
}

describe("ChatStore subscription", () => {
  it("notifies once per applied frame and never on ignored frames", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    let notifications = 0;
    store.subscribe(() => {
      notifications += 1;
    });
    emit(stateEvent(0, snapshotData("s1", [{ id: "m1", order: 1 }])));
    expect(notifications).toBe(1);
    expect(selectMessages(store.getSnapshot()).map((m) => m.id)).toEqual(["m1"]);
    // Stale duplicate: same reference, no notification.
    emit(stateEvent(0, snapshotData("s1", [{ id: "m1", order: 1 }])));
    expect(notifications).toBe(1);
  });

  it("selectors project messages and generation state", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    emit(stateEvent(0, snapshotData("s1", [])));
    expect(selectMessages(store.getSnapshot())).toEqual([]);
    expect(selectGenerating(store.getSnapshot())).toBe(false);
  });
});

describe("ChatStore detail cache", () => {
  it("caches turn detail and never refetches while scoped", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    emit(stateEvent(0, snapshotData("s1", [])));
    const seen: string[] = [];
    const fetch = turnFetcher(seen);
    const first = await store.fetchTurnDetails("s1", "t1", fetch);
    const second = await store.fetchTurnDetails("s1", "t1", fetch);
    expect(first).toEqual({
      success: true,
      turn: {
        turnId: "t1",
        assistantMessageId: "assistant-t1",
        turnPresentation: { turnId: "t1", startedAt: 1, steps: [] }
      }
    });
    expect(second).toBe(first);
    expect(seen).toEqual(["fetchTurnDetails:t1"]);
    expect(store.detailCacheSize()).toBe(1);
  });

  it("rejects mismatched detail without caching it", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    emit(stateEvent(0, snapshotData("s1", [])));
    const fetch: DetailFetcher = async () => ({
      ok: true,
      result: {
        success: true,
        turn: {
          turnId: "other",
          assistantMessageId: "assistant-other",
          turnPresentation: { turnId: "other", startedAt: 1, steps: [] }
        }
      }
    });
    expect(await store.fetchTurnDetails("s1", "t1", fetch)).toBeNull();
    expect(store.detailCacheSize()).toBe(0);
  });

  it("does not cache failures or let light bodies overwrite full detail", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    emit(stateEvent(0, snapshotData("s1", [])));
    let calls = 0;
    const flaky: DetailFetcher = async () => {
      calls += 1;
      return calls === 1
        ? { ok: false, error: "boom" }
        : {
            ok: true,
            result: {
              success: true,
              turn: {
                turnId: "t1",
                assistantMessageId: "assistant-t1",
                turnPresentation: { turnId: "t1", startedAt: 1, steps: [] }
              }
            }
          };
    };
    expect(await store.fetchTurnDetails("s1", "t1", flaky)).toBeNull();
    // Stream traffic for the same turn leaves the detail slot alone.
    emit({
      connectionId: "conn-1",
      deliveryIndex: 1,
      kind: "statePatch",
      data: { liveTurnDelta: { turnId: "t1", upsertSteps: [{ id: "s1" }] } }
    });
    const detail = await store.fetchTurnDetails("s1", "t1", flaky);
    expect(detail).toEqual({
      success: true,
      turn: {
        turnId: "t1",
        assistantMessageId: "assistant-t1",
        turnPresentation: { turnId: "t1", startedAt: 1, steps: [] }
      }
    });
    expect(calls).toBe(2);
  });

  it("shares one promise across concurrent fetches for a key", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    emit(stateEvent(0, snapshotData("s1", [])));
    let release!: (v: { ok: true; result: unknown }) => void;
    const gate = new Promise<{ ok: true; result: unknown }>((resolve) => {
      release = resolve;
    });
    const fetch = vi.fn(async () => gate);
    const a = store.fetchTurnDetails("s1", "t1", fetch);
    const b = store.fetchTurnDetails("s1", "t1", fetch);
    release({
      ok: true,
      result: {
        success: true,
        turn: {
          turnId: "t1",
          assistantMessageId: "assistant-t1",
          turnPresentation: { turnId: "t1", startedAt: 1, steps: [] }
        }
      }
    });
    const expected = {
      success: true,
      turn: {
        turnId: "t1",
        assistantMessageId: "assistant-t1",
        turnPresentation: { turnId: "t1", startedAt: 1, steps: [] }
      }
    };
    expect(await a).toEqual(expected);
    expect(await b).toEqual(expected);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("drops detail on connection change and preserves the transcript", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    emit(stateEvent(0, snapshotData("s1", [{ id: "m1", order: 1 }])));
    const seen: string[] = [];
    await store.fetchTurnDetails("s1", "t1", turnFetcher(seen));
    expect(store.detailCacheSize()).toBe(1);
    emit(stateEvent(0, snapshotData("s1", [{ id: "m1", order: 1 }]), "conn-2"));
    expect(store.detailCacheSize()).toBe(0);
    expect(selectMessages(store.getSnapshot()).map((m) => m.id)).toEqual(["m1"]);
    await store.fetchTurnDetails("s1", "t1", turnFetcher(seen));
    expect(seen).toEqual(["fetchTurnDetails:t1", "fetchTurnDetails:t1"]);
  });

  it("clears connection-scoped detail on disconnect but keeps the transcript", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    emit(stateEvent(0, snapshotData("s1", [{ id: "m1", order: 1 }])));
    await store.fetchTurnDetails("s1", "t1", turnFetcher([]));
    await store.disconnect();
    expect(store.detailCacheSize()).toBe(0);
    expect(selectMessages(store.getSnapshot()).map((m) => m.id)).toEqual(["m1"]);
  });
});

describe("ChatStore execute facade", () => {
  it("invalidates session detail and archive on mutating success only", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    emit(stateEvent(0, snapshotData("s1", [])));
    const seen: string[] = [];
    await store.fetchTurnDetails("s1", "t1", turnFetcher(seen));
    const version = store.getSnapshot().detailsVersion;
    expect(await store.execute("cancel")).toBe(true);
    expect(store.detailCacheSize()).toBe(1);
    expect(store.getSnapshot().detailsVersion).toBe(version);
    expect(await store.execute("rewindTo", { runId: "r1" })).toBe(true);
    expect(store.detailCacheSize()).toBe(0);
    expect(store.getSnapshot().detailsVersion).toBe(version + 1);
    await store.fetchTurnDetails("s1", "t1", turnFetcher(seen));
    expect(seen).toEqual(["fetchTurnDetails:t1", "fetchTurnDetails:t1"]);
  });

  it("leaves caches alone when a mutation fails", async () => {
    const failing: TransportAdapter = {
      connect: async () => info(),
      execute: async (_cid, request) => ({
        ok: true,
        body: { id: request.id, error: { code: 1, message: "denied" } }
      }),
      disconnect: async () => {}
    };
    const store = new ChatStore(failing);
    await store.connect("/tmp/ws", "code");
    (store as unknown as { onStreamEvent: (e: RuntimeStreamEvent) => void }).onStreamEvent(
      stateEvent(0, snapshotData("s1", []))
    );
    await store.fetchTurnDetails("s1", "t1", turnFetcher([]));
    expect(await store.execute("rewindTo", { runId: "r1" })).toBe(false);
    expect(store.detailCacheSize()).toBe(1);
  });
});

describe("ChatStore pagination", () => {
  function olderFetcher(pages: Record<number, unknown[]>): DetailFetcher {
    return async (_method, params) => ({
      ok: true,
      result: {
        messages: pages[params["beforeOrder"] as number] ?? [],
        olderAvailable: false
      }
    });
  }

  it("prepends older pages with dedupe and ignores foreign sessions", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    emit(stateEvent(0, snapshotData("s1", [{ id: "m5", order: 5 }])));
    const fetch = olderFetcher({
      5: [
        { id: "m3", order: 3 },
        { id: "m4", order: 4 }
      ],
      3: [{ id: "m3", order: 3 }]
    });
    expect(await store.fetchOlderPage("s1", 5, fetch)).toBe(true);
    expect(store.getSnapshot().archived?.messages.map((m) => m.id)).toEqual(["m3", "m4"]);
    // Live window untouched — the page never enters the reducer base.
    expect(selectMessages(store.getSnapshot()).map((m) => m.id)).toEqual(["m5"]);
    expect(await store.fetchOlderPage("s1", 3, fetch)).toBe(true);
    expect(store.getSnapshot().archived?.messages.map((m) => m.id)).toEqual(["m3", "m4"]);
    expect(await store.fetchOlderPage("other", 5, fetch)).toBe(false);
  });

  it("rejects malformed pages without touching the buffer", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    emit(stateEvent(0, snapshotData("s1", [])));
    const bad: DetailFetcher = async () => ({ ok: true, result: { messages: [{ noId: 1 }] } });
    expect(await store.fetchOlderPage("s1", 9, bad)).toBe(false);
    expect(store.getSnapshot().archived).toBeNull();
  });

  it("drops the archived window when the focused chat changes", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    emit(stateEvent(0, snapshotData("s1", [])));
    await store.fetchOlderPage("s1", 9, olderFetcher({ 9: [{ id: "m1", order: 1 }] }));
    expect(store.getSnapshot().archived?.messages.map((m) => m.id)).toEqual(["m1"]);
    emit(stateEvent(1, snapshotData("s2", [])));
    expect(store.getSnapshot().archived).toBeNull();
    expect(store.getSnapshot().focusedSessionId).toBe("s2");
  });
});

describe("ChatStore connection status", () => {
  it("projects idle → ready → stopped for composer gating", async () => {
    const { store } = harness();
    expect(store.connectionStatus()).toBe("idle");
    await store.connect("/tmp/ws", "code");
    expect(store.connectionStatus()).toBe("ready");
    await store.disconnect();
    expect(store.connectionStatus()).toBe("stopped");
  });

  it("projects failed connects", async () => {
    const store = new ChatStore({
      connect: async () => {
        throw new Error("refused");
      },
      execute: async () => ({ ok: false, body: null, transportError: "x" }),
      disconnect: async () => {}
    });
    await expect(store.connect("/tmp/ws", "code")).rejects.toThrow("refused");
    expect(store.connectionStatus()).toBe("failed");
  });

  it("replaces the transcript from a reconnect snapshot without clearing it first", async () => {
    vi.useFakeTimers();
    try {
      let connectionNumber = 0;
      const eventCallbacks: Array<(event: RuntimeStreamEvent) => void> = [];
      const transport: TransportAdapter = {
        initialSnapshotBarrier: true,
        connect: async (_root, _surface, onEvent, _onLoss) => {
          connectionNumber += 1;
          eventCallbacks.push(onEvent);
          const connectionId = `conn-${connectionNumber}`;
          const messages =
            connectionNumber === 1
              ? [{ id: "m1", order: 1, role: "user", text: "before reconnect" }]
              : [
                  { id: "m1", order: 1, role: "user", text: "before reconnect" },
                  { id: "m2", order: 2, role: "assistant", text: "after reconnect" }
                ];
          onEvent({
            connectionId,
            deliveryIndex: 0,
            kind: "state",
            data: {
              ...snapshotData("s1", messages),
              runtimeInstanceId: `runtime-${connectionId}`
            }
          });
          return info(connectionId);
        },
        execute: async (_connectionId, request) => ({
          ok: true,
          body: { id: request.id, result: null }
        }),
        disconnect: async () => {}
      };
      const store = new ChatStore(transport);
      await store.connect("/tmp/ws", "code");
      expect(selectMessages(store.getSnapshot()).map((message) => message.id)).toEqual(["m1"]);
      eventCallbacks[0]!({
        connectionId: "conn-1",
        deliveryIndex: 1,
        kind: "state",
        data: { runtimeInstanceId: "runtime-conn-1" }
      });
      await vi.advanceTimersByTimeAsync(250);
      expect(store.connectionStatus()).toBe("ready");
      expect(selectMessages(store.getSnapshot()).map((message) => message.id)).toEqual([
        "m1",
        "m2"
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("ChatStore send commands", () => {
  it("adopts the composerQueue array from snapshots and patches", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    expect(store.getSnapshot().composerQueue).toEqual([]);
    const queue = [
      { id: "q1", text: "first", queuedAt: 1 },
      { id: "q2", text: "second", queuedAt: 2, imageAttachmentIds: ["a1"], steer: true }
    ];
    emit(stateEvent(0, { ...snapshotData("s1", []), composerQueue: queue }));
    const adopted = store.getSnapshot().composerQueue;
    expect(adopted.map((item) => [item.id, item.text, item.attachmentCount, item.steer])).toEqual([
      ["q1", "first", 0, false],
      ["q2", "second", 1, true]
    ]);
    // A patch without the queue leaves it unchanged.
    emit({
      connectionId: "conn-1",
      deliveryIndex: 1,
      kind: "statePatch",
      data: { streamingText: "hi" }
    });
    expect(store.getSnapshot().composerQueue).toBe(adopted);
    // An unchanged queue keeps its reference.
    emit(stateEvent(2, { ...snapshotData("s1", []), composerQueue: queue }));
    expect(store.getSnapshot().composerQueue).toBe(adopted);
    emit(stateEvent(3, { ...snapshotData("s1", []), composerQueue: [] }));
    expect(store.getSnapshot().composerQueue).toEqual([]);
    // `composerQueue` is a patchable key: a patch replaces the queue, null clears.
    emit({
      connectionId: "conn-1",
      deliveryIndex: 4,
      kind: "statePatch",
      data: { composerQueue: [{ id: "q3", text: "patched", queuedAt: 3, steerable: false }] }
    });
    expect(
      store.getSnapshot().composerQueue.map((item) => [item.id, item.text, item.steerable])
    ).toEqual([["q3", "patched", false]]);
    emit({
      connectionId: "conn-1",
      deliveryIndex: 5,
      kind: "statePatch",
      data: { composerQueue: null }
    });
    expect(store.getSnapshot().composerQueue).toEqual([]);
  });

  it("decodes legacy single-slot queue payloads", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    emit(stateEvent(0, { ...snapshotData("s1", []), composerQueue: { text: "old", queuedAt: 5 } }));
    expect(store.getSnapshot().composerQueue).toEqual([
      {
        id: null,
        text: "old",
        attachmentCount: 0,
        steerable: true,
        steerBlockedReason: null,
        steer: false,
        goal: false,
        queuedAt: 5
      }
    ]);
    emit(stateEvent(1, { ...snapshotData("s1", []), composerQueue: null }));
    expect(store.getSnapshot().composerQueue).toEqual([]);
  });

  it("sends non-empty text and reports queued results", async () => {
    const sent: unknown[] = [];
    const capturing: TransportAdapter = {
      connect: async () => info(),
      execute: async (_cid, request) => {
        sent.push(request.params);
        return { ok: true, body: { id: request.id, result: { success: true, queued: true } } };
      },
      disconnect: async () => {}
    };
    const store = new ChatStore(capturing);
    await store.connect("/tmp/ws", "code");
    expect(await store.sendMessage("  hello  ")).toEqual({ ok: true, queued: true });
    expect(sent).toEqual([{ text: "  hello  ", clientMessageId: expect.any(String) }]);
  });

  it("pages older history from the oldest known order, and not at all from an empty window", async () => {
    const sent: Array<Record<string, unknown>> = [];
    const store = new ChatStore({
      connect: async () => info(),
      execute: async (_cid, request) => {
        sent.push({ method: request.method, ...(request.params as Record<string, unknown>) });
        return { ok: true, body: { id: request.id, result: { messages: [] } } };
      },
      disconnect: async () => {}
    });
    type PrivateStore = { onStreamEvent: (e: RuntimeStreamEvent) => void };
    const emit = (event: RuntimeStreamEvent) =>
      (store as unknown as PrivateStore).onStreamEvent(event);
    await store.connect("/tmp/ws", "code");

    emit(stateEvent(1, { ...snapshotData("s1", []), transcriptOlderAvailable: true }));
    expect(await store.loadOlderMessages()).toBe(false);
    expect(sent.filter((call) => call["method"] === "fetchOlderMessages")).toEqual([]);

    emit(
      stateEvent(2, {
        ...snapshotData("s1", [{ id: "m7", order: 7, role: "user", text: "hi", createdAt: 7 }]),
        transcriptOlderAvailable: true
      })
    );
    expect(await store.loadOlderMessages()).toBe(true);
    expect(sent.at(-1)).toMatchObject({ method: "fetchOlderMessages", id: "s1", beforeOrder: 7 });
  });

  it("takes olderAvailable from the page, clears it on an empty page and shares one in-flight page", async () => {
    const pages = [
      {
        messages: [{ id: "m6", order: 6, role: "user", text: "a", createdAt: 6 }],
        olderAvailable: true
      },
      { messages: [], olderAvailable: true }
    ];
    let fetches = 0;
    const store = new ChatStore({
      connect: async () => info(),
      execute: async (_cid, request) => {
        fetches += 1;
        await Promise.resolve();
        return { ok: true, body: { id: request.id, result: pages.shift() } };
      },
      disconnect: async () => {}
    });
    type PrivateStore = { onStreamEvent: (e: RuntimeStreamEvent) => void };
    await store.connect("/tmp/ws", "code");
    (store as unknown as PrivateStore).onStreamEvent(
      stateEvent(1, {
        ...snapshotData("s1", [{ id: "m7", order: 7, role: "user", text: "hi", createdAt: 7 }]),
        transcriptOlderAvailable: true
      })
    );
    await Promise.all([store.loadOlderMessages(), store.loadOlderMessages()]);
    expect(fetches).toBe(1);
    expect(store.getSnapshot().stream.transcriptOlderAvailable).toBe(true);
    expect(store.getSnapshot().stream.messages.map((m) => m.id)).toEqual(["m6", "m7"]);
    await store.loadOlderMessages();
    expect(store.getSnapshot().stream.transcriptOlderAvailable).toBe(false);
  });

  it("refuses blank text locally without touching the transport", async () => {
    const execute = vi.fn();
    const store = new ChatStore({
      connect: async () => info(),
      execute,
      disconnect: async () => {}
    });
    await store.connect("/tmp/ws", "code");
    expect(await store.sendMessage("   ")).toEqual({ ok: false, queued: false, reason: "empty" });
    expect(execute).not.toHaveBeenCalled();
  });

  it("reports transport and action failures with reasons and no retry", async () => {
    const failing: TransportAdapter = {
      connect: async () => info(),
      execute: async (_cid, request) => ({
        ok: true,
        body: { id: request.id, error: { code: 1, message: "denied" } }
      }),
      disconnect: async () => {}
    };
    const store = new ChatStore(failing);
    await store.connect("/tmp/ws", "code");
    expect(await store.sendMessage("hi")).toEqual({ ok: false, queued: false, reason: "denied" });
    expect(await store.cancelGeneration()).toBe(false);
  });

  it("cancels generation and drives the queue through the facade", async () => {
    const calls: Array<[string, unknown, string | undefined]> = [];
    const store = new ChatStore({
      connect: async () => info(),
      execute: async (_cid, request) => {
        calls.push([request.method, request.params, request.sessionId]);
        const result =
          request.method === "steerComposerQueue"
            ? { success: false, reason: "attachments_after_run" }
            : { success: true };
        return { ok: true, body: { id: request.id, result } };
      },
      disconnect: async () => {}
    });
    await store.connect("/tmp/ws", "code");
    expect(await store.cancelGeneration()).toBe(true);
    expect(await store.clearQueue()).toBe(true);
    expect(await store.clearQueue("q2")).toBe(true);
    expect(await store.updateQueuedMessage("q1", "edited")).toBe(true);
    expect(await store.updateQueuedMessage(null, "legacy")).toBe(true);
    expect(await store.steerQueuedMessage("q1")).toEqual({
      success: false,
      reason: "attachments_after_run"
    });
    expect(calls.map(([method, params]) => [method, params])).toEqual([
      ["cancel", undefined],
      ["clearComposerQueue", undefined],
      ["clearComposerQueue", { id: "q2" }],
      ["updateComposerQueue", { text: "edited", id: "q1" }],
      ["updateComposerQueue", { text: "legacy" }],
      ["steerComposerQueue", { id: "q1" }]
    ]);
  });
});

describe("ChatStore incognito", () => {
  it("adopts the snapshot flag (missing = false) and keeps it across patches", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "chat");
    expect(store.getSnapshot().incognito).toBe(false);
    emit(stateEvent(0, { ...snapshotData("s1"), incognito: true }));
    expect(store.getSnapshot().incognito).toBe(true);
    emit({
      connectionId: "conn-1",
      deliveryIndex: 1,
      kind: "statePatch",
      data: { generating: true }
    });
    expect(store.getSnapshot().incognito).toBe(true);
    emit(stateEvent(2, snapshotData("s2")));
    expect(store.getSnapshot().incognito).toBe(false);
  });
});

describe("ChatStore approval mode", () => {
  it("adopts the snapshot mode tolerantly (missing/unknown = accept-edits)", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    expect(store.getSnapshot().approvalMode).toBe("accept-edits");
    emit(stateEvent(0, { ...snapshotData("s1"), approvalMode: "plan" }));
    expect(store.getSnapshot().approvalMode).toBe("plan");
    // Patches never carry it: the mode survives a scalar patch.
    emit({
      connectionId: "conn-1",
      deliveryIndex: 1,
      kind: "statePatch",
      data: { generating: true }
    });
    expect(store.getSnapshot().approvalMode).toBe("plan");
    emit(stateEvent(2, { ...snapshotData("s1"), approvalMode: "bogus" }));
    expect(store.getSnapshot().approvalMode).toBe("accept-edits");
    emit(stateEvent(3, { ...snapshotData("s1"), approvalMode: "full-auto" }));
    expect(store.getSnapshot().approvalMode).toBe("full-auto");
    emit(stateEvent(4, snapshotData("s1")));
    expect(store.getSnapshot().approvalMode).toBe("accept-edits");
  });

  it("sends setApprovalMode for the displayed chat and reports the verdict", async () => {
    const calls: Array<[string, unknown, string | undefined]> = [];
    let verdict: unknown = { success: true };
    const store = new ChatStore({
      connect: async () => info(),
      execute: async (_cid, request) => {
        calls.push([request.method, request.params, request.sessionId]);
        return { ok: true, body: { id: request.id, result: verdict } };
      },
      disconnect: async () => {}
    });
    await store.connect("/tmp/ws", "code");
    (store as unknown as { onStreamEvent: (e: RuntimeStreamEvent) => void }).onStreamEvent(
      stateEvent(0, snapshotData("s-plan"))
    );
    expect(await store.setApprovalMode("plan")).toEqual({ success: true });
    verdict = { success: false, reason: "mode must be ask|accept-edits|full-auto|plan" };
    expect(await store.setApprovalMode("ask")).toEqual({
      success: false,
      reason: "mode must be ask|accept-edits|full-auto|plan"
    });
    expect(calls).toEqual([
      ["setApprovalMode", { mode: "plan" }, "s-plan"],
      ["setApprovalMode", { mode: "ask" }, "s-plan"]
    ]);
    // No optimistic copy: the view waits for the runtime snapshot.
    expect(store.getSnapshot().approvalMode).toBe("accept-edits");
  });

  it("sends resolvePlanApproval for the displayed chat and reports the verdict", async () => {
    const calls: Array<[string, unknown, string | undefined]> = [];
    let verdict: unknown = { success: true, queued: false };
    const store = new ChatStore({
      connect: async () => info(),
      execute: async (_cid, request) => {
        calls.push([request.method, request.params, request.sessionId]);
        return { ok: true, body: { id: request.id, result: verdict } };
      },
      disconnect: async () => {}
    });
    await store.connect("/tmp/ws", "code");
    (store as unknown as { onStreamEvent: (e: RuntimeStreamEvent) => void }).onStreamEvent(
      stateEvent(0, snapshotData("s-plan"))
    );
    expect(await store.resolvePlanApproval({ decision: "approve" })).toEqual({
      success: true
    });
    verdict = { success: false, reason: "no plan awaiting approval" };
    expect(
      await store.resolvePlanApproval({ decision: "request_changes", feedback: "more detail" })
    ).toEqual({ success: false, reason: "no plan awaiting approval" });
    expect(calls).toEqual([
      ["resolvePlanApproval", { decision: "approve" }, "s-plan"],
      ["resolvePlanApproval", { decision: "request_changes", feedback: "more detail" }, "s-plan"]
    ]);
  });
});

describe("ChatStore executeRaw", () => {
  it("returns payloads for catalog reads without invalidating detail", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    emit(stateEvent(0, snapshotData("s1", [])));
    await store.fetchTurnDetails("s1", "t1", turnFetcher([]));
    const outcome = await store.executeRaw("listSessions", undefined);
    expect(outcome.kind).toBe("ok");
    expect(store.detailCacheSize()).toBe(1);
  });
});

describe("ChatStore snapshot models", () => {
  it("adopts model identity and filters non-strings", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    expect(store.getSnapshot().models).toEqual({
      activeModel: null,
      activeProvider: null,
      chatThinkingMode: null,
      chatThinkingEffective: null,
      availableModels: []
    });
    emit(
      stateEvent(0, { ...snapshotData("s1", []), activeModel: "m1", availableModels: ["m1", 7] })
    );
    expect(store.getSnapshot().models).toEqual({
      activeModel: "m1",
      activeProvider: null,
      chatThinkingMode: null,
      chatThinkingEffective: null,
      availableModels: ["m1"]
    });
  });

  it("adopts the chat's own thinking level and drops it when the snapshot says null", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    emit(stateEvent(0, { ...snapshotData("s1", []), activeModel: "m1", chatThinkingMode: "high" }));
    expect(store.getSnapshot().models.chatThinkingMode).toBe("high");
    emit(stateEvent(1, { ...snapshotData("s2", []), activeModel: "m1", chatThinkingMode: null }));
    expect(store.getSnapshot().models.chatThinkingMode).toBeNull();
  });

  it("adopts the chat's own provider pick from the snapshot", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    emit(
      stateEvent(0, {
        ...snapshotData("s1", []),
        activeModel: "claude",
        activeProvider: "anthropic",
        availableModels: ["claude"]
      })
    );
    expect(store.getSnapshot().models.activeProvider).toBe("anthropic");
    emit(
      stateEvent(1, { ...snapshotData("s2", []), activeModel: "qwen", activeProvider: "lmstudio" })
    );
    expect(store.getSnapshot().models).toMatchObject({
      activeModel: "qwen",
      activeProvider: "lmstudio"
    });
  });

  it("keeps the models reference for identical content and clears fields a snapshot omits", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    const full = { activeModel: "m1", availableModels: ["m1", "m2"] };
    emit(stateEvent(0, { ...snapshotData("s1", []), ...full }));
    const before = store.getSnapshot();
    emit(stateEvent(1, { ...snapshotData("s1", []), ...full }));
    expect(store.getSnapshot().models).toBe(before.models);
    emit(stateEvent(2, snapshotData("s1", [])));
    expect(store.getSnapshot().models).toMatchObject({ activeModel: null, availableModels: [] });
  });
});

describe("ChatStore sendMessage attachments", () => {
  function recordingStore(result: unknown = { success: true }): {
    store: ChatStore;
    sent: unknown[];
  } {
    const sent: unknown[] = [];
    const store = new ChatStore({
      connect: async () => info(),
      execute: async (_cid, request) => {
        sent.push(request.params);
        return { ok: true, body: { id: request.id, result } };
      },
      disconnect: async () => {}
    });
    return { store, sent };
  }

  it("sends exactly the given ids as the kind-agnostic attachments list", async () => {
    const { store, sent } = recordingStore();
    await store.connect("/tmp/ws", "code");
    expect(await store.sendMessage("hi")).toEqual({ ok: true, queued: false });
    expect(sent[0]).toEqual({ text: "hi", clientMessageId: expect.any(String) });
    expect(await store.sendMessage("hi", { attachments: ["img-1", "doc-2"] })).toEqual({
      ok: true,
      queued: false
    });
    expect(sent[1]).toEqual({
      text: "hi",
      attachments: ["img-1", "doc-2"],
      clientMessageId: expect.any(String)
    });
    await store.sendMessage("hi", { attachments: [] });
    expect(sent[2]).toEqual({ text: "hi", clientMessageId: expect.any(String) });
  });

  it("sends comments on changed lines without any text", async () => {
    const { store, sent } = recordingStore();
    await store.connect("/tmp/ws", "code");
    const comment = {
      path: "src/a.ts",
      line: 4,
      kind: "added" as const,
      code: "x",
      text: "Shorter"
    };
    expect(await store.sendMessage("", { codeComments: [comment] })).toMatchObject({ ok: true });
    expect(sent[0]).toMatchObject({ text: "", codeComments: [comment] });
    expect(await store.sendMessage("", { codeComments: [] })).toMatchObject({ reason: "empty" });
  });

  it("names every send and reuses a caller's clientMessageId for a retry", async () => {
    const { store, sent } = recordingStore();
    await store.connect("/tmp/ws", "code");
    await store.sendMessage("hi");
    await store.sendMessage("hi");
    await store.sendMessage("hi", { clientMessageId: "retry-1" });
    const ids = sent.map((params) => (params as { clientMessageId?: string }).clientMessageId);
    expect(ids[0]).not.toBe(ids[1]);
    expect(ids[2]).toBe("retry-1");
  });

  it("allows attachment-only sends but refuses fully empty ones locally", async () => {
    const { store, sent } = recordingStore();
    await store.connect("/tmp/ws", "code");
    expect(await store.sendMessage("   ")).toEqual({ ok: false, queued: false, reason: "empty" });
    expect(sent).toEqual([]);
    expect(await store.sendMessage("", { attachments: ["img-1"] })).toEqual({
      ok: true,
      queued: false
    });
    expect(sent[0]).toEqual({
      text: "",
      attachments: ["img-1"],
      clientMessageId: expect.any(String)
    });
  });

  it("reports attachment_missing with the runtime code and missing ids", async () => {
    const { store } = recordingStore({
      success: false,
      code: "attachment_missing",
      reason: "Attachment expired — re-attach it",
      missing: ["img-1", 7]
    });
    await store.connect("/tmp/ws", "code");
    expect(await store.sendMessage("hi", { attachments: ["img-1"] })).toEqual({
      ok: false,
      queued: false,
      reason: "Attachment expired — re-attach it",
      code: "attachment_missing",
      missing: ["img-1"]
    });
  });
});

describe("ChatStore pending prompts", () => {
  const permission = {
    toolCallId: "c1",
    toolName: "shell_start",
    reason: "Needs approval",
    command: "rm -rf /tmp/x"
  };
  const userInput = {
    id: "q1",
    kind: "choice",
    question: "Pick one",
    options: [{ id: "o1", label: "One" }],
    allowFreeform: false
  };

  it("adopts and clears prompts from snapshots", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    emit(stateEvent(0, { ...snapshotData("s1", []), pendingPermission: permission }));
    expect(store.getSnapshot().pendingPermission?.toolName).toBe("shell_start");
    emit(stateEvent(1, { ...snapshotData("s1", []), pendingPermission: permission }));
    const stable = store.getSnapshot();
    emit(stateEvent(2, { ...snapshotData("s1", []), pendingPermission: permission }));
    // Identical content keeps the reference (no subscriber churn).
    expect(store.getSnapshot().pendingPermission).toBe(stable.pendingPermission);
    emit(
      stateEvent(3, {
        ...snapshotData("s1", []),
        pendingPermission: null,
        pendingUserInput: userInput
      })
    );
    expect(store.getSnapshot().pendingPermission).toBeNull();
    expect(store.getSnapshot().pendingUserInput?.question).toBe("Pick one");
  });

  it("sets and clears the permission ask from patches", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    emit(stateEvent(0, snapshotData("s1", [])));
    emit({
      connectionId: "conn-1",
      deliveryIndex: 1,
      kind: "statePatch",
      data: { pendingPermission: permission }
    });
    expect(store.getSnapshot().pendingPermission?.toolName).toBe("shell_start");

    const asked = store.getSnapshot();
    emit({
      connectionId: "conn-1",
      deliveryIndex: 2,
      kind: "statePatch",
      data: { generating: true }
    });
    expect(store.getSnapshot().pendingPermission).toBe(asked.pendingPermission);

    emit({
      connectionId: "conn-1",
      deliveryIndex: 3,
      kind: "statePatch",
      data: { pendingPermission: null }
    });
    expect(store.getSnapshot().pendingPermission).toBeNull();
  });

  it("ignores a permission patch the reducer dropped", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    emit(stateEvent(0, snapshotData("s1", [])));
    emit({
      connectionId: "conn-1",
      deliveryIndex: 5,
      kind: "statePatch",
      data: { pendingPermission: permission }
    });
    expect(store.getSnapshot().pendingPermission).toBeNull();
  });

  it("clears both asks when a full snapshot omits them", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    emit(
      stateEvent(0, {
        ...snapshotData("s1", []),
        pendingPermission: permission,
        pendingUserInput: userInput
      })
    );
    expect(store.getSnapshot().pendingUserInput?.question).toBe("Pick one");
    emit(stateEvent(1, snapshotData("s1", [])));
    expect(store.getSnapshot().pendingPermission).toBeNull();
    expect(store.getSnapshot().pendingUserInput).toBeNull();
  });
});

describe("ChatStore session list and created chats", () => {
  it("counts sessionListUpdated frames", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "chat");
    emit(stateEvent(0, snapshotData("s1", [])));
    expect(store.getSnapshot().sessionListRevision).toBe(0);
    emit({ connectionId: "conn-1", deliveryIndex: 1, kind: "sessionListUpdated", data: null });
    emit({ connectionId: "conn-1", deliveryIndex: 2, kind: "sessionListUpdated", data: null });
    expect(store.getSnapshot().sessionListRevision).toBe(2);
  });

  it("addresses a created chat before the state frame confirms it", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "chat");
    emit(stateEvent(0, snapshotData("s1", [])));
    store.adoptCreatedSession("s2");
    expect(store.getSnapshot().focusedSessionId).toBe("s2");
    emit(stateEvent(1, snapshotData("s2", [])));
    expect(store.getSnapshot().focusedSessionId).toBe("s2");
  });
});

describe("ChatStore runtime errors", () => {
  it("adopts flat error frames and dedupes identical repeats", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    emit(stateEvent(0, snapshotData("s1", [])));
    emit({ connectionId: "conn-1", deliveryIndex: 1, kind: "runtimeError", data: null });
    expect(store.getSnapshot().lastRuntimeError).toBeNull();
    const frame = { type: "runtimeError", category: "provider", message: "reset", timestamp: 9 };
    emit({ connectionId: "conn-1", deliveryIndex: 2, kind: "runtimeError", data: frame });
    expect(store.getSnapshot().lastRuntimeError).toEqual({
      category: "provider",
      message: "reset",
      timestamp: 9
    });
    const stable = store.getSnapshot();
    emit({ connectionId: "conn-1", deliveryIndex: 3, kind: "runtimeError", data: { ...frame } });
    expect(store.getSnapshot().lastRuntimeError).toBe(stable.lastRuntimeError);
  });

  it("dismisses locally and clears on connection change", async () => {
    const { store, emit } = harness();
    await store.connect("/tmp/ws", "code");
    emit(stateEvent(0, snapshotData("s1", [])));
    emit({
      connectionId: "conn-1",
      deliveryIndex: 1,
      kind: "runtimeError",
      data: { type: "runtimeError", category: "sync", message: "down", timestamp: 1 }
    });
    store.dismissRuntimeError();
    expect(store.getSnapshot().lastRuntimeError).toBeNull();
    store.dismissRuntimeError();
    emit({
      connectionId: "conn-1",
      deliveryIndex: 2,
      kind: "runtimeError",
      data: { type: "runtimeError", category: "sync", message: "down", timestamp: 2 }
    });
    expect(store.getSnapshot().lastRuntimeError).not.toBeNull();
    emit(stateEvent(3, snapshotData("s1", []), "conn-2"));
    expect(store.getSnapshot().lastRuntimeError).toBeNull();
  });
});

describe("ChatStore parallel chats", () => {
  function recording(): { store: ChatStore; requests: IpcRequest[]; emit: Harness["emit"] } {
    const requests: IpcRequest[] = [];
    const transport: TransportAdapter = {
      connect: async () => info(),
      execute: async (_cid, request) => {
        requests.push(request);
        return { ok: true, body: { id: request.id, result: { success: true } } };
      },
      disconnect: async () => {}
    };
    const store = new ChatStore(transport);
    type PrivateStore = { onStreamEvent: (e: RuntimeStreamEvent) => void };
    return {
      store,
      requests,
      emit: (event) => (store as unknown as PrivateStore).onStreamEvent(event)
    };
  }

  it("stamps the displayed chat on session-scoped actions only", async () => {
    const { store, requests, emit } = recording();
    await store.connect("/tmp/ws", "code");
    emit(stateEvent(0, snapshotData("chat-a")));
    await store.sendMessage("hi");
    await store.cancelGeneration();
    await store.execute("listSessions");
    await store.execute("switchSession", { id: "chat-b" });
    // Until the focused snapshot for chat-b lands, chat-a is what is displayed.
    await store.execute("setModel", { model: "m" });
    emit(stateEvent(1, snapshotData("chat-b")));
    await store.execute("rewindTo", { runId: "r1" });
    expect(requests.map((r) => [r.method, r.sessionId])).toEqual([
      ["sendMessage", "chat-a"],
      ["cancel", "chat-a"],
      ["listSessions", undefined],
      ["switchSession", undefined],
      ["setModel", "chat-a"],
      ["rewindTo", "chat-b"]
    ]);
    expect("sessionId" in (requests[2] as object)).toBe(false);
    expect(store.sessionScopeFor("attach")).toBe("chat-b");
    expect(store.sessionScopeFor("deleteSession")).toBeUndefined();
  });

  it("exposes the runtime activity map typed, from snapshots and patches", async () => {
    const { store, emit } = recording();
    await store.connect("/tmp/ws", "code");
    expect(store.getSnapshot().sessionActivity).toEqual({});
    emit(
      stateEvent(0, {
        ...snapshotData("chat-a"),
        sessionActivity: {
          "chat-a": {
            status: "running",
            generating: true,
            phase: "streaming",
            pendingPermission: false,
            pendingUserInput: false
          },
          "chat-b": {
            status: "waiting_permission",
            generating: true,
            phase: "tool",
            pendingPermission: true,
            pendingUserInput: false
          },
          "": { generating: true },
          broken: 7
        }
      })
    );
    const first = store.getSnapshot().sessionActivity;
    expect(Object.keys(first).sort()).toEqual(["chat-a", "chat-b"]);
    expect(first["chat-b"]).toEqual({
      status: "waiting_permission",
      generating: true,
      phase: "tool",
      pendingPermission: true,
      pendingUserInput: false,
      error: null
    });

    // A patch that does not touch the map keeps its reference.
    emit({
      connectionId: "conn-1",
      deliveryIndex: 1,
      kind: "statePatch",
      data: { streamingText: "x" }
    });
    expect(store.getSnapshot().sessionActivity).toBe(first);

    // chat-b finished and was released; chat-a failed.
    emit({
      connectionId: "conn-1",
      deliveryIndex: 2,
      kind: "statePatch",
      data: {
        sessionActivity: {
          "chat-a": {
            status: "failed",
            generating: false,
            phase: "failed",
            pendingPermission: false,
            pendingUserInput: false,
            error: "Provider unreachable"
          }
        }
      }
    });
    expect(store.getSnapshot().sessionActivity).toEqual({
      "chat-a": {
        status: "failed",
        generating: false,
        phase: "failed",
        pendingPermission: false,
        pendingUserInput: false,
        error: "Provider unreachable"
      }
    });
  });
});
