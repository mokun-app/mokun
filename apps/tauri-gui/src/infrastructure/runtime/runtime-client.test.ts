import { describe, expect, it, vi } from "vitest";
import { RuntimeClient, type TransportAdapter } from "./runtime-client.js";
import type {
  RuntimeConnectionInfo,
  RuntimeStreamEvent,
  RuntimeTransportLoss
} from "@mokun/runtime/ipc/browser";

function makeInfo(connectionId = "conn-1"): RuntimeConnectionInfo {
  return {
    connectionId,
    runtimeInstanceId: "rt-1",
    buildHash: "abc",
    protocolVersion: 1,
    ownership: "owned"
  };
}

function snapshotEvent(connectionId: string, deliveryIndex = 0): RuntimeStreamEvent {
  return {
    connectionId,
    deliveryIndex,
    kind: "state",
    data: { runtimeInstanceId: `runtime-${connectionId}`, messages: [] }
  };
}

function makeTransport(
  overrides?: Partial<TransportAdapter>
): TransportAdapter & { calls: string[] } {
  const calls: string[] = [];
  const defaultExecute: TransportAdapter["execute"] = async (_connectionId, request) => {
    calls.push(request.method);
    return { ok: true, body: { id: request.id, result: { success: true } } };
  };
  const overrideExecute = overrides?.execute;
  return {
    connect: async () => makeInfo(),
    disconnect: async () => {},
    ...overrides,
    calls,
    execute: overrideExecute
      ? async (connectionId, request, options) => {
          calls.push(request.method);
          return overrideExecute(connectionId, request, options);
        }
      : defaultExecute
  };
}

describe("RuntimeClient", () => {
  it("projects connect status without restamping native delivery indices", async () => {
    const transport = makeTransport();
    const client = new RuntimeClient(transport);
    const seen: number[] = [];
    await client.connect("/tmp/ws", "code", (event) => {
      seen.push(event.deliveryIndex);
    });
    expect(client.connectionStatus().state).toBe("ready");
    // Generic action-only test doubles do not opt into the native snapshot
    // barrier, but the client still never invents stream indices.
    expect(seen).toEqual([]);
  });

  it("buffers a channel event that arrives before connect returns", async () => {
    const seen: RuntimeStreamEvent[] = [];
    const transport: TransportAdapter = {
      initialSnapshotBarrier: true,
      connect: async (_root, _surface, onEvent) => {
        onEvent(snapshotEvent("conn-before-return", 17));
        return makeInfo("conn-before-return");
      },
      execute: async (_connectionId, request) => ({
        ok: true,
        body: { id: request.id, result: null }
      }),
      disconnect: async () => {}
    };
    const client = new RuntimeClient(transport);
    await client.connect("/tmp/ws", "code", (event) => seen.push(event));
    expect(seen).toEqual([snapshotEvent("conn-before-return", 17)]);
  });

  it("waits for a channel event when connect returns first", async () => {
    let deliver!: (event: RuntimeStreamEvent) => void;
    const seen: RuntimeStreamEvent[] = [];
    const transport: TransportAdapter = {
      initialSnapshotBarrier: true,
      connect: async (_root, _surface, onEvent) => {
        deliver = onEvent;
        return makeInfo("conn-return-first");
      },
      execute: async (_connectionId, request) => ({
        ok: true,
        body: { id: request.id, result: null }
      }),
      disconnect: async () => {}
    };
    const client = new RuntimeClient(transport);
    let settled = false;
    const pending = client.connect("/tmp/ws", "code", (event) => seen.push(event));
    void pending.finally(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    deliver(snapshotEvent("conn-return-first", 0));
    await pending;
    expect(seen).toEqual([snapshotEvent("conn-return-first", 0)]);
  });

  it("accepts 1,000 deterministic channel/connect order permutations", async () => {
    for (let index = 0; index < 1_000; index += 1) {
      const connectionId = `permutation-${index}`;
      let deliver!: (event: RuntimeStreamEvent) => void;
      const transport: TransportAdapter = {
        initialSnapshotBarrier: true,
        connect: async (_root, _surface, onEvent) => {
          if (index % 2 === 0) onEvent(snapshotEvent(connectionId, index));
          else deliver = onEvent;
          return makeInfo(connectionId);
        },
        execute: async (_connectionId, request) => ({
          ok: true,
          body: { id: request.id, result: null }
        }),
        disconnect: async () => {}
      };
      const seen: RuntimeStreamEvent[] = [];
      const pending = new RuntimeClient(transport).connect("/tmp/ws", "code", (event) => {
        seen.push(event);
      });
      if (index % 2 === 1) deliver(snapshotEvent(connectionId, index));
      await pending;
      expect(seen).toEqual([snapshotEvent(connectionId, index)]);
    }
  });

  it("rejects a patch before the initial snapshot instead of applying it", async () => {
    const transport: TransportAdapter = {
      initialSnapshotBarrier: true,
      connect: async (_root, _surface, onEvent) => {
        onEvent({
          connectionId: "conn-patch-first",
          deliveryIndex: 0,
          kind: "statePatch",
          data: { streamingText: "partial" }
        });
        return makeInfo("conn-patch-first");
      },
      execute: async (_connectionId, request) => ({
        ok: true,
        body: { id: request.id, result: null }
      }),
      disconnect: async () => {}
    };
    await expect(new RuntimeClient(transport).connect("/tmp/ws", "code", () => {})).rejects.toThrow(
      "initial runtime snapshot barrier"
    );
  });

  it("invalidates malformed initial state and bounded pre-adoption overflow", async () => {
    const malformed: TransportAdapter = {
      initialSnapshotBarrier: true,
      connect: async (_root, _surface, onEvent) => {
        onEvent({ connectionId: "conn-malformed", deliveryIndex: 0, kind: "state", data: {} });
        return makeInfo("conn-malformed");
      },
      execute: async (_connectionId, request) => ({
        ok: true,
        body: { id: request.id, result: null }
      }),
      disconnect: async () => {}
    };
    await expect(new RuntimeClient(malformed).connect("/tmp/ws", "code", () => {})).rejects.toThrow(
      "malformed initial runtime snapshot"
    );

    const overflowing: TransportAdapter = {
      initialSnapshotBarrier: true,
      connect: async (_root, _surface, onEvent) => {
        onEvent(snapshotEvent("conn-overflow"));
        for (let index = 1; index <= 1_024; index += 1) {
          onEvent(snapshotEvent("conn-overflow", index));
        }
        return makeInfo("conn-overflow");
      },
      execute: async (_connectionId, request) => ({
        ok: true,
        body: { id: request.id, result: null }
      }),
      disconnect: async () => {}
    };
    await expect(
      new RuntimeClient(overflowing).connect("/tmp/ws", "code", () => {})
    ).rejects.toThrow("runtime event queue overflow");
  });

  it("rejects delayed frames from connection A after connection B is active", async () => {
    const callbacks: Array<(event: RuntimeStreamEvent) => void> = [];
    const seen: RuntimeStreamEvent[] = [];
    let connectionNumber = 0;
    const transport: TransportAdapter = {
      initialSnapshotBarrier: true,
      connect: async (_root, _surface, onEvent) => {
        connectionNumber += 1;
        callbacks.push(onEvent);
        const id = `conn-${connectionNumber}`;
        onEvent(snapshotEvent(id));
        return makeInfo(id);
      },
      execute: async (_connectionId, request) => ({
        ok: true,
        body: { id: request.id, result: null }
      }),
      disconnect: async () => {}
    };
    const client = new RuntimeClient(transport);
    await client.connect("/tmp/ws", "code", (event) => seen.push(event));
    await client.disconnect();
    await client.connect("/tmp/ws", "code", (event) => seen.push(event));
    callbacks[0]?.({
      connectionId: "conn-1",
      deliveryIndex: 1,
      kind: "statePatch",
      data: { streamingText: "stale" }
    });
    expect(seen.map((event) => event.connectionId)).toEqual(["conn-1", "conn-2"]);
  });

  it("reconnects once after a native transport loss and preserves identity", async () => {
    vi.useFakeTimers();
    try {
      const lossCallbacks: Array<(loss: RuntimeTransportLoss) => void> = [];
      let connectionNumber = 0;
      const transport: TransportAdapter = {
        initialSnapshotBarrier: true,
        connect: async (_root, _surface, onEvent, onLoss) => {
          connectionNumber += 1;
          const id = `conn-${connectionNumber}`;
          lossCallbacks.push(onLoss ?? (() => {}));
          onEvent(snapshotEvent(id));
          return makeInfo(id);
        },
        execute: async (_connectionId, request) => ({
          ok: true,
          body: { id: request.id, result: null }
        }),
        disconnect: async () => {}
      };
      const client = new RuntimeClient(transport);
      await client.connect("/tmp/ws", "code", () => {});
      lossCallbacks[0]!({ connectionId: "conn-1", reason: "runtime-exit" });
      expect(client.connectionStatus().state).toBe("reconnecting");
      await vi.advanceTimersByTimeAsync(250);
      expect(client.connectionStatus()).toMatchObject({
        state: "ready",
        info: { connectionId: "conn-2" }
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("replays the durable native lease on reconnect instead of the consumed grant", async () => {
    vi.useFakeTimers();
    try {
      const connectOptions: Array<
        { workspaceGrantId?: string; workspaceLeaseId?: string } | undefined
      > = [];
      let loss!: (loss: RuntimeTransportLoss) => void;
      let attempts = 0;
      const transport: TransportAdapter = {
        initialSnapshotBarrier: true,
        connect: async (_root, _surface, onEvent, onLoss, options) => {
          attempts += 1;
          connectOptions.push(options);
          loss = onLoss ?? (() => {});
          onEvent(snapshotEvent(`conn-${attempts}`));
          return makeInfo(`conn-${attempts}`);
        },
        execute: async (_connectionId, request) => ({
          ok: true,
          body: { id: request.id, result: null }
        }),
        disconnect: async () => {}
      };
      const client = new RuntimeClient(transport);
      await client.connect("/tmp/ws", "code", () => {}, "one-shot-grant", "durable-lease");
      loss({ connectionId: "conn-1", reason: "socket-closed" });
      await vi.advanceTimersByTimeAsync(250);
      expect(attempts).toBe(2);
      // The durable lease wins whenever it exists — the one-shot grant stays
      // unconsumed — and the reconnect replay presents the lease again.
      expect(connectOptions[0]).toEqual({ workspaceLeaseId: "durable-lease" });
      expect(connectOptions[1]).toEqual({ workspaceLeaseId: "durable-lease" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancels reconnect backoff on explicit disconnect", async () => {
    vi.useFakeTimers();
    try {
      let reconnects = 0;
      let loss!: (loss: RuntimeTransportLoss) => void;
      const transport: TransportAdapter = {
        initialSnapshotBarrier: true,
        connect: async (_root, _surface, onEvent, onLoss) => {
          reconnects += 1;
          loss = onLoss ?? (() => {});
          onEvent(snapshotEvent("conn-1"));
          return makeInfo();
        },
        execute: async (_connectionId, request) => ({
          ok: true,
          body: { id: request.id, result: null }
        }),
        disconnect: async () => {}
      };
      const client = new RuntimeClient(transport);
      await client.connect("/tmp/ws", "code", () => {});
      loss({ connectionId: "conn-1", reason: "socket-closed" });
      await client.disconnect();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(reconnects).toBe(1);
      expect(client.connectionStatus().state).toBe("stopped");
    } finally {
      vi.useRealTimers();
    }
  });

  it("reconnects after a loss even when an earlier backoff was cancelled", async () => {
    vi.useFakeTimers();
    try {
      let connects = 0;
      let loss!: (loss: RuntimeTransportLoss) => void;
      const transport: TransportAdapter = {
        initialSnapshotBarrier: true,
        connect: async (_root, _surface, onEvent, onLoss) => {
          connects += 1;
          loss = onLoss ?? (() => {});
          onEvent(snapshotEvent(`conn-${connects}`));
          return makeInfo(`conn-${connects}`);
        },
        execute: async (_connectionId, request) => ({
          ok: true,
          body: { id: request.id, result: null }
        }),
        disconnect: async () => {}
      };
      const client = new RuntimeClient(transport);
      await client.connect("/tmp/ws", "code", () => {});
      loss({ connectionId: "conn-1", reason: "socket-closed" });
      await client.disconnect();
      await client.connect("/tmp/other", "chat", () => {});
      loss({ connectionId: "conn-2", reason: "socket-closed" });
      expect(client.connectionStatus().state).toBe("reconnecting");
      await vi.advanceTimersByTimeAsync(10_000);
      expect(connects).toBe(3);
      expect(client.connectionStatus().state).toBe("ready");
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects parallel connect attempts (single-flight)", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const transport = makeTransport({
      connect: async () => {
        await gate;
        return makeInfo();
      }
    });
    const client = new RuntimeClient(transport);
    const first = client.connect("/tmp/ws", "code", () => {});
    await expect(client.connect("/tmp/ws", "code", () => {})).rejects.toThrow(
      "connect already in progress"
    );
    release();
    await first;
  });

  it("refuses to execute when not connected", async () => {
    const client = new RuntimeClient(makeTransport());
    await expect(client.execute("listSessions")).rejects.toThrow("not connected");
  });

  it("rejects mismatched response ids instead of misattributing results", async () => {
    const transport = makeTransport({
      execute: async () => ({ ok: true, body: { id: "other", result: {} } })
    });
    const client = new RuntimeClient(transport);
    await client.connect("/tmp/ws", "code", () => {});
    const outcome = await client.execute("listSessions", undefined, { requestId: "req-1" });
    expect(outcome).toEqual({
      kind: "transportError",
      id: "req-1",
      message: "response id mismatch"
    });
  });

  it("surfaces envelope errors without retrying the mutation", async () => {
    const transport = makeTransport({
      execute: async (_cid, request) => ({
        ok: true,
        body: { id: request.id, error: { code: 7, message: "denied" } }
      })
    });
    const client = new RuntimeClient(transport);
    await client.connect("/tmp/ws", "code", () => {});
    const outcome = await client.execute("sendMessage", { text: "hi" });
    expect(outcome.kind).toBe("envelopeError");
    expect(transport.calls).toEqual(["sendMessage"]);
  });

  it("aborts waiting on AbortSignal without touching the server", async () => {
    const execute = vi.fn();
    const transport = makeTransport({ execute });
    const client = new RuntimeClient(transport);
    await client.connect("/tmp/ws", "code", () => {});
    const controller = new AbortController();
    controller.abort();
    await expect(
      client.execute("cancel", undefined, { signal: controller.signal })
    ).rejects.toThrow();
    expect(execute).not.toHaveBeenCalled();
  });

  it("hands the signal to the transport, which ends the request in flight", async () => {
    const execute = vi.fn(async () => ({
      ok: true,
      body: { id: "never-matches", result: {} }
    }));
    const client = new RuntimeClient(makeTransport({ execute }));
    await client.connect("/tmp/ws", "code", () => {});
    const controller = new AbortController();
    await client.execute("requestDesignAction", {}, { signal: controller.signal });
    expect(execute).toHaveBeenCalledWith(expect.any(String), expect.anything(), {
      signal: controller.signal
    });
  });
});

describe("RuntimeClient and a runtime it could not join", () => {
  it.each([
    ["runtime_protocol_mismatch: speaks protocol 2", "incompatible"],
    ["runtime_sandbox_floor: pid 7", "failed"],
    ["runtime_unreachable: does not answer", "failed"]
  ])("keeps the code of %s", async (message, state) => {
    const client = new RuntimeClient(
      makeTransport({
        // The shell rejects with a plain string.
        connect: () => Promise.reject(message)
      })
    );
    await expect(client.connect("/tmp/ws", "code", () => {})).rejects.toBeDefined();
    expect(client.connectionStatus()).toEqual({ state, message });
  });
});

describe("RuntimeClient and a runtime that is shutting down", () => {
  const ending = {
    id: "unknown",
    error: { code: 503, message: "This runtime is shutting down", reason: "runtime_ending" }
  };

  function transportOf(answers: unknown[]) {
    let connects = 0;
    const transport = makeTransport({
      connect: async () => makeInfo(`conn-${++connects}`),
      execute: async (connectionId, request) => ({
        ok: true,
        body: answers.shift() ?? { id: request.id, result: connectionId }
      })
    });
    return { transport, connects: () => connects };
  }

  it("connects again and sends the request once more", async () => {
    const { transport, connects } = transportOf([ending]);
    const client = new RuntimeClient(transport);
    await client.connect("/tmp/ws", "code", () => {});
    const outcome = await client.execute("listSessions");
    expect(outcome).toMatchObject({ kind: "ok", result: "conn-2" });
    expect(connects()).toBe(2);
    expect(transport.calls).toEqual(["listSessions", "listSessions"]);
  });

  it("retries only once", async () => {
    const { transport } = transportOf([ending, ending]);
    const client = new RuntimeClient(transport);
    await client.connect("/tmp/ws", "code", () => {});
    const outcome = await client.execute("listSessions");
    expect(outcome).toMatchObject({ kind: "envelopeError", reason: "runtime_ending" });
    expect(transport.calls).toHaveLength(2);
  });

  it("sends nothing again after the client was stopped", async () => {
    const { transport } = transportOf([ending]);
    const client = new RuntimeClient(transport);
    await client.connect("/tmp/ws", "code", () => {});
    const pending = client.execute("listSessions");
    await client.disconnect();
    await expect(pending).resolves.toMatchObject({ reason: "runtime_ending" });
    expect(transport.calls).toHaveLength(1);
  });
});
