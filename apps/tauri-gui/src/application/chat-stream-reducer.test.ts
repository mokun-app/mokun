import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  INITIAL_CHAT_STREAM_STATE,
  PATCHABLE_SCALAR_KEYS,
  applyStreamEvent,
  type ChatStreamState,
  type WireMessage
} from "./chat-stream-reducer.js";
import { EMPTY_TOOL_DIAGNOSTICS } from "../domain/composer-tool-surface.js";
import type { RuntimeStreamEvent, RuntimeStreamEventKind } from "@mokun/runtime/ipc/browser";

function evt(
  deliveryIndex: number,
  kind: RuntimeStreamEventKind,
  data: unknown,
  connectionId = "conn-1"
): RuntimeStreamEvent {
  return { connectionId, deliveryIndex, kind, data };
}

function msg(id: string, order: number, text = id): WireMessage {
  return { id, order, text };
}

function snapshot(data: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    runtimeInstanceId: "rt-1",
    messages: [],
    liveTurnPresentation: null,
    streamingText: null,
    streamingReasoning: null,
    generating: false,
    transcriptOlderAvailable: false,
    ...data
  };
}

function bootstrap(messages: WireMessage[] = [msg("m1", 1), msg("m2", 2)]): ChatStreamState {
  return applyStreamEvent(INITIAL_CHAT_STREAM_STATE, evt(0, "state", snapshot({ messages })));
}

describe("applyStreamEvent", () => {
  it("adopts the initial snapshot as the only bootstrap source", () => {
    const state = applyStreamEvent(
      INITIAL_CHAT_STREAM_STATE,
      evt(
        0,
        "state",
        snapshot({
          messages: [msg("m1", 1), msg("m2", 2)],
          maxContextTokens: 65_536,
          mcpConnected: 7,
          mcpTotal: 8
        })
      )
    );
    expect(state.connectionId).toBe("conn-1");
    expect(state.messages.map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(state.needsFreshSnapshot).toBe(false);
    expect(state.lastDeliveryIndex).toBe(0);
    expect(state.scalars.maxContextTokens).toBe(65_536);
    expect(state.scalars.mcpConnected).toBe(7);
    expect(state.scalars.mcpTotal).toBe(8);
  });

  it("reads providerCatalogStatus from snapshots and patches; absent or malformed means no rows", () => {
    const row = {
      provider: "lmstudio",
      isDefault: true,
      state: "unreachable",
      modelCount: 0,
      catalogFetchedAt: null,
      lastCheckedAt: 1_700_000_000_000,
      lastError: "connection refused",
      nextRetryAt: null
    };
    const first = applyStreamEvent(
      INITIAL_CHAT_STREAM_STATE,
      evt(0, "state", snapshot({ providerCatalogStatus: [row, { provider: 3 }] }))
    );
    expect(first.providerCatalogStatus).toEqual([row]);

    const recovered = { ...row, state: "ok", lastError: null };
    const patched = applyStreamEvent(
      first,
      evt(1, "statePatch", { providerCatalogStatus: [recovered] })
    );
    expect(patched.providerCatalogStatus).toEqual([recovered]);
    expect(
      applyStreamEvent(patched, evt(2, "statePatch", { generating: true })).providerCatalogStatus
    ).toBe(patched.providerCatalogStatus);
    expect(
      applyStreamEvent(patched, evt(2, "statePatch", { providerCatalogStatus: null }))
        .providerCatalogStatus
    ).toEqual([]);

    const cleared = applyStreamEvent(patched, evt(2, "state", snapshot()));
    expect(cleared.providerCatalogStatus).toEqual([]);
    expect(
      applyStreamEvent(
        INITIAL_CHAT_STREAM_STATE,
        evt(0, "state", snapshot({ providerCatalogStatus: "down" }))
      ).providerCatalogStatus
    ).toEqual([]);
  });

  it("reads connectedProviders from snapshots and patches; absent means null (older runtime)", () => {
    const row = {
      provider: "anthropic",
      label: "Anthropic",
      kind: "apiKey",
      enabledModelCount: 1,
      credential: "rejected",
      isLive: false,
      selfHosted: false
    };
    const first = applyStreamEvent(
      INITIAL_CHAT_STREAM_STATE,
      evt(0, "state", snapshot({ connectedProviders: [row, { provider: 3 }] }))
    );
    expect(first.connectedProviders).toEqual([row]);
    const patched = applyStreamEvent(
      first,
      evt(1, "statePatch", { connectedProviders: [{ ...row, credential: "ok" }] })
    );
    expect(patched.connectedProviders?.[0]?.credential).toBe("ok");
    expect(
      applyStreamEvent(patched, evt(2, "statePatch", { generating: true })).connectedProviders
    ).toBe(patched.connectedProviders);
    expect(applyStreamEvent(patched, evt(2, "state", snapshot())).connectedProviders).toBeNull();
  });

  it("reads unavailableModels from snapshots only; absent or malformed means none", () => {
    const gone = { provider: "openrouter", model: "vendor/retired:free" };
    const first = applyStreamEvent(
      INITIAL_CHAT_STREAM_STATE,
      evt(0, "state", snapshot({ unavailableModels: [gone, { provider: "openrouter" }, 7] }))
    );
    expect(first.unavailableModels).toEqual([gone]);

    const patched = applyStreamEvent(first, evt(1, "statePatch", { generating: true }));
    expect(patched.unavailableModels).toEqual([gone]);

    // An older runtime sends no field: nothing is hidden.
    expect(applyStreamEvent(patched, evt(2, "state", snapshot())).unavailableModels).toEqual([]);
    expect(
      applyStreamEvent(
        INITIAL_CHAT_STREAM_STATE,
        evt(0, "state", snapshot({ unavailableModels: "nope" }))
      ).unavailableModels
    ).toEqual([]);
  });

  it("reads modelChoices with their provider labels; absent means the older runtime's null", () => {
    const choice = { provider: "lmstudio", providerLabel: "LM Studio", model: "qwen-7b" };
    const first = applyStreamEvent(
      INITIAL_CHAT_STREAM_STATE,
      evt(0, "state", snapshot({ modelChoices: [choice, { provider: "x" }] }))
    );
    expect(first.modelChoices).toEqual([choice]);
    expect(applyStreamEvent(first, evt(1, "state", snapshot())).modelChoices).toBeNull();
  });

  it("keeps the optional facts of a model choice, only when well-formed", () => {
    const choice = {
      provider: "lmstudio",
      providerLabel: "LM Studio",
      model: "acme-7b",
      displayName: " Acme 7B ",
      contextTokens: 16384,
      hosting: "local",
      loaded: false
    };
    const bad = { provider: "x", model: "y", displayName: " ", contextTokens: -1, hosting: "moon" };
    const state = applyStreamEvent(
      INITIAL_CHAT_STREAM_STATE,
      evt(0, "state", snapshot({ modelChoices: [choice, bad] }))
    );
    expect(state.modelChoices).toEqual([
      { ...choice, displayName: "Acme 7B" },
      { provider: "x", providerLabel: "x", model: "y" }
    ]);
  });

  it("applies messagesDelta appends, in-place replacements, and removals in order", () => {
    let state = bootstrap();
    state = applyStreamEvent(
      state,
      evt(1, "statePatch", {
        messagesDelta: { upsert: [msg("m3", 3), { ...msg("m2", 2), text: "edited" }] }
      })
    );
    expect(state.messages.map((m) => `${m.id}:${m.text}`)).toEqual(["m1:m1", "m2:edited", "m3:m3"]);
    state = applyStreamEvent(
      state,
      evt(2, "statePatch", { messagesDelta: { upsert: [], removeIds: ["m1"] } })
    );
    expect(state.messages.map((m) => m.id)).toEqual(["m2", "m3"]);
  });

  it("inserts ordered upserts by order rather than appending", () => {
    let state = bootstrap([msg("m1", 1), msg("m3", 3)]);
    state = applyStreamEvent(
      state,
      evt(1, "statePatch", { messagesDelta: { upsert: [msg("m2", 2)] } })
    );
    expect(state.messages.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
  });

  it("applies liveTurnDelta on the same turn and starts fresh on turn switch", () => {
    let state = bootstrap([]);
    state = applyStreamEvent(
      state,
      evt(1, "statePatch", {
        liveTurnPresentation: { turnId: "t1", steps: [{ id: "s1" }], startedAt: 10 }
      })
    );
    state = applyStreamEvent(
      state,
      evt(2, "statePatch", {
        liveTurnDelta: { turnId: "t1", upsertSteps: [{ id: "s2" }], removeStepIds: ["s1"] }
      })
    );
    expect(state.liveTurn?.steps.map((s) => s.id)).toEqual(["s2"]);
    state = applyStreamEvent(
      state,
      evt(3, "statePatch", { liveTurnDelta: { turnId: "t2", upsertSteps: [{ id: "n1" }] } })
    );
    expect(state.liveTurn?.turnId).toBe("t2");
    expect(state.liveTurn?.steps.map((s) => s.id)).toEqual(["n1"]);
  });

  it("clears the live turn on explicit null and replaces on full presentation", () => {
    let state = bootstrap([]);
    state = applyStreamEvent(
      state,
      evt(1, "statePatch", {
        liveTurnPresentation: { turnId: "t1", steps: [{ id: "s1" }], startedAt: 1 }
      })
    );
    expect(state.liveTurn?.turnId).toBe("t1");
    state = applyStreamEvent(state, evt(2, "statePatch", { liveTurnPresentation: null }));
    expect(state.liveTurn).toBeNull();
  });

  it("concatenates reasoning appends and replaces on full value", () => {
    let state = applyStreamEvent(
      INITIAL_CHAT_STREAM_STATE,
      evt(0, "state", snapshot({ streamingReasoning: "hello" }))
    );
    state = applyStreamEvent(state, evt(1, "statePatch", { streamingReasoningAppend: " world" }));
    expect(state.streamingReasoning).toBe("hello world");
    state = applyStreamEvent(state, evt(2, "statePatch", { streamingReasoning: null }));
    expect(state.streamingReasoning).toBeNull();
  });

  it("invalidates on reasoning-append-without-base instead of fabricating a body", () => {
    const state = bootstrap([]);
    const next = applyStreamEvent(
      state,
      evt(1, "statePatch", { streamingReasoningAppend: "orphan" })
    );
    expect(next.needsFreshSnapshot).toBe(true);
    expect(next.invalidatedReason).toBe("reasoning-append-without-base");
    expect(next.messages).toEqual([]);
    expect(next.streamingReasoning).toBeNull();
  });

  it("concatenates answer-text appends and replaces or clears on full value", () => {
    let state = applyStreamEvent(
      INITIAL_CHAT_STREAM_STATE,
      evt(0, "state", snapshot({ streamingText: "" }))
    );
    state = applyStreamEvent(state, evt(1, "statePatch", { streamingTextAppend: "Hello 🌍" }));
    state = applyStreamEvent(state, evt(2, "statePatch", { streamingTextAppend: "!" }));
    expect(state.streamingText).toBe("Hello 🌍!");
    state = applyStreamEvent(state, evt(3, "statePatch", { streamingText: "rewritten" }));
    expect(state.streamingText).toBe("rewritten");
    state = applyStreamEvent(state, evt(4, "statePatch", { streamingText: null }));
    expect(state.streamingText).toBeNull();
    expect(state.needsFreshSnapshot).toBe(false);
  });

  it("invalidates on text-append-without-base or a malformed text append", () => {
    const orphan = applyStreamEvent(
      bootstrap([]),
      evt(1, "statePatch", { streamingTextAppend: "orphan" })
    );
    expect(orphan.invalidatedReason).toBe("text-append-without-base");
    expect(orphan.streamingText).toBeNull();

    const base = applyStreamEvent(
      INITIAL_CHAT_STREAM_STATE,
      evt(0, "state", snapshot({ streamingText: "a" }))
    );
    const malformed = applyStreamEvent(base, evt(1, "statePatch", { streamingTextAppend: 42 }));
    expect(malformed.invalidatedReason).toBe("malformed-text-append");
    expect(malformed.streamingText).toBe("a");
  });

  it("applies every patch key in the shared runtime contract", () => {
    // contracts/agent-state-patchable-keys.json is the runtime's
    // PATCHABLE_STATE_KEYS. A key missing here silently freezes that field in
    // this client (how `streamingTextAppend` once went unapplied).
    const contract = JSON.parse(
      readFileSync(
        new URL("../../../../contracts/agent-state-patchable-keys.json", import.meta.url),
        "utf8"
      )
    ) as { keys: string[] };
    const base = applyStreamEvent(
      INITIAL_CHAT_STREAM_STATE,
      evt(0, "state", snapshot({ streamingText: "a", streamingReasoning: "r" }))
    );
    const dedicated: Record<string, unknown> = {
      streamingText: "b",
      streamingTextAppend: "+",
      streamingReasoning: "s",
      streamingReasoningAppend: "+",
      liveTurnPresentation: { turnId: "t1", steps: [], startedAt: 1 },
      liveTurnDelta: { turnId: "t1", upsertSteps: [{ id: "s1" }] },
      messagesDelta: { upsert: [msg("m9", 9)] },
      workspaceFilesRevision: 7,
      todos: [{ id: "t1", content: "write tests", status: "in_progress" }],
      workspaceSummary: "a small notes app",
      providerCatalogStatus: [
        {
          provider: "lmstudio",
          isDefault: true,
          state: "ok",
          modelCount: 2,
          catalogFetchedAt: null,
          lastCheckedAt: null,
          lastError: null,
          nextRetryAt: null
        }
      ],
      connectedProviders: [],
      localEngine: { phase: "off", downloads: [] },
      toolDiagnostics: { mcpConnectedServerNames: ["notes"] }
    };
    const scalars = new Set<string>(PATCHABLE_SCALAR_KEYS);
    for (const key of contract.keys) {
      if (scalars.has(key)) continue;
      expect(Object.keys(dedicated), `unhandled contract key ${key}`).toContain(key);
      const next = applyStreamEvent(base, evt(1, "statePatch", { [key]: dedicated[key] }));
      expect(next.needsFreshSnapshot, key).toBe(false);
      expect(next, key).not.toEqual({ ...base, lastDeliveryIndex: 1 });
    }
  });

  it("patches the status scalars and objects without a fresh snapshot, null clearing them", () => {
    const base = applyStreamEvent(
      INITIAL_CHAT_STREAM_STATE,
      evt(
        0,
        "state",
        snapshot({
          mcpConnected: 1,
          mcpTotal: 2,
          maxContextTokens: 8192,
          contextWindowSource: "assumed",
          workspaceSummary: "old summary",
          toolDiagnostics: { mcpConnectedServerNames: ["notes"] }
        })
      )
    );
    const next = applyStreamEvent(
      base,
      evt(1, "statePatch", {
        mcpConnected: 2,
        maxContextTokens: 32_768,
        contextWindowSource: "discovered",
        activeTodoObligationEpochId: "epoch-7",
        workspaceSummary: "new summary",
        toolDiagnostics: { mcpConnectedServerNames: ["notes", "files"] }
      })
    );
    expect(next.needsFreshSnapshot).toBe(false);
    expect(next.scalars.mcpConnected).toBe(2);
    expect(next.scalars.mcpTotal).toBe(2);
    expect(next.scalars.maxContextTokens).toBe(32_768);
    expect(next.scalars.contextWindowSource).toBe("discovered");
    expect(next.scalars.activeTodoObligationEpochId).toBe("epoch-7");
    expect(next.workspaceSummary).toBe("new summary");
    expect(next.toolDiagnostics.mcpConnectedServerNames).toEqual(["notes", "files"]);

    const cleared = applyStreamEvent(
      next,
      evt(2, "statePatch", {
        activeTodoObligationEpochId: null,
        workspaceSummary: null,
        toolDiagnostics: null
      })
    );
    expect(cleared.scalars.activeTodoObligationEpochId).toBeUndefined();
    expect(cleared.workspaceSummary).toBe("");
    expect(cleared.toolDiagnostics).toEqual(EMPTY_TOOL_DIAGNOSTICS);
  });

  it("replaces the todo list from patches and keeps it when the key is absent", () => {
    let state = applyStreamEvent(
      INITIAL_CHAT_STREAM_STATE,
      evt(0, "state", snapshot({ todos: [{ id: "t1", content: "a", status: "pending" }] }))
    );
    expect(state.todos.map((todo) => todo.id)).toEqual(["t1"]);
    state = applyStreamEvent(
      state,
      evt(1, "statePatch", {
        todos: [
          { id: "t1", content: "a", status: "completed" },
          { id: "t2", content: "b", status: "in_progress", kind: "work" }
        ]
      })
    );
    expect(state.todos.map((todo) => todo.status)).toEqual(["completed", "in_progress"]);
    const kept = state.todos;
    state = applyStreamEvent(state, evt(2, "statePatch", { generating: true }));
    expect(state.todos).toBe(kept);
    state = applyStreamEvent(state, evt(3, "statePatch", { todos: null }));
    expect(state.todos).toEqual([]);
  });

  it("tracks workspaceFilesRevision from snapshots and patches", () => {
    let state = applyStreamEvent(INITIAL_CHAT_STREAM_STATE, evt(0, "state", snapshot()));
    expect(state.workspaceFilesRevision).toBe(0);
    state = applyStreamEvent(state, evt(1, "state", snapshot({ workspaceFilesRevision: 4 })));
    expect(state.workspaceFilesRevision).toBe(4);
    state = applyStreamEvent(state, evt(2, "statePatch", { workspaceFilesRevision: 5 }));
    expect(state.workspaceFilesRevision).toBe(5);
    state = applyStreamEvent(state, evt(3, "statePatch", { generating: true }));
    expect(state.workspaceFilesRevision).toBe(5);
    state = applyStreamEvent(state, evt(4, "statePatch", { workspaceFilesRevision: "x" }));
    expect(state.workspaceFilesRevision).toBe(5);
  });

  it("replaces composerQueue from snapshots and patches; null clears", () => {
    const queue = [{ id: "q1", text: "a", queuedAt: 1, steerable: true }];
    let state = applyStreamEvent(
      INITIAL_CHAT_STREAM_STATE,
      evt(0, "state", snapshot({ composerQueue: queue }))
    );
    expect(state.scalars.composerQueue).toEqual(queue);
    state = applyStreamEvent(state, evt(1, "statePatch", { generating: true }));
    expect(state.scalars.composerQueue).toEqual(queue);
    const next = [{ id: "q2", text: "b", queuedAt: 2, steerable: false }];
    state = applyStreamEvent(state, evt(2, "statePatch", { composerQueue: next }));
    expect(state.needsFreshSnapshot).toBe(false);
    expect(state.scalars.composerQueue).toEqual(next);
    state = applyStreamEvent(state, evt(3, "statePatch", { composerQueue: null }));
    expect(state.scalars.composerQueue).toBeUndefined();
  });

  it("treats absent patch fields as unchanged and explicit null as cleared", () => {
    let state = applyStreamEvent(
      INITIAL_CHAT_STREAM_STATE,
      evt(0, "state", snapshot({ generating: true, generationNotice: "working" }))
    );
    state = applyStreamEvent(state, evt(1, "statePatch", { streamingText: "hi" }));
    expect(state.scalars.generating).toBe(true);
    expect(state.scalars.generationNotice).toBe("working");
    state = applyStreamEvent(state, evt(2, "statePatch", { generationNotice: null }));
    expect(state.scalars.generationNotice).toBeUndefined();
    expect(state.scalars.generating).toBe(true);
  });

  it("reads a full snapshot as the whole state: an omitted scalar is cleared, a patch never carries snapshot-only keys", () => {
    let state = applyStreamEvent(
      INITIAL_CHAT_STREAM_STATE,
      evt(
        0,
        "state",
        snapshot({
          generating: true,
          activeSkills: [{ id: "a", name: "A" }],
          pendingUserInput: { id: "q" }
        })
      )
    );
    expect(state.scalars.activeSkills).toBeDefined();
    expect(state.scalars.pendingUserInput).toBeDefined();
    state = applyStreamEvent(state, evt(1, "statePatch", { pendingUserInput: null }));
    expect(state.scalars.pendingUserInput).toBeDefined();
    state = applyStreamEvent(state, evt(2, "state", snapshot({ generating: true })));
    expect(state.scalars.generating).toBe(true);
    expect(state.scalars.activeSkills).toBeUndefined();
    expect(state.scalars.pendingUserInput).toBeUndefined();
  });

  it("keeps the scalars object when a patch changes no scalar", () => {
    let state = applyStreamEvent(
      INITIAL_CHAT_STREAM_STATE,
      evt(0, "state", snapshot({ generating: true, tokensPerSecond: 40, streamingText: "" }))
    );
    const before = state.scalars;
    state = applyStreamEvent(state, evt(1, "statePatch", { streamingTextAppend: "tok" }));
    state = applyStreamEvent(
      state,
      evt(2, "statePatch", { generating: true, tokensPerSecond: 40 })
    );
    state = applyStreamEvent(state, evt(3, "statePatch", { generationNotice: null }));
    expect(state.scalars).toBe(before);
    state = applyStreamEvent(state, evt(4, "statePatch", { tokensPerSecond: 41 }));
    expect(state.scalars).not.toBe(before);
    expect(state.scalars.tokensPerSecond).toBe(41);
    expect(before.tokensPerSecond).toBe(40);
  });

  it("ignores unknown patch fields observably", () => {
    const state = bootstrap();
    const next = applyStreamEvent(state, evt(1, "statePatch", { futureField: { x: 1 } }));
    expect(next.needsFreshSnapshot).toBe(false);
    expect(next.messages.map((m) => m.id)).toEqual(["m1", "m2"]);
  });

  it("ignores stale duplicates by reference", () => {
    const state = bootstrap();
    const dup = applyStreamEvent(state, evt(0, "statePatch", { streamingText: "late" }));
    expect(dup).toBe(state);
  });

  it("invalidates on index gaps and preserves the transcript", () => {
    const state = bootstrap();
    const next = applyStreamEvent(state, evt(5, "statePatch", { streamingText: "skipped" }));
    expect(next.needsFreshSnapshot).toBe(true);
    expect(next.invalidatedReason).toBe("frame-gap");
    expect(next.messages.map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(next.streamingText).toBeNull();
  });

  it("ignores foreign-connection patches but adopts foreign snapshots", () => {
    const state = bootstrap();
    const foreignPatch = applyStreamEvent(
      state,
      evt(1, "statePatch", { streamingText: "foreign" }, "conn-2")
    );
    expect(foreignPatch).toBe(state);
    const adopted = applyStreamEvent(
      state,
      evt(0, "state", snapshot({ messages: [msg("n1", 1)] }), "conn-2")
    );
    expect(adopted.connectionId).toBe("conn-2");
    expect(adopted.messages.map((m) => m.id)).toEqual(["n1"]);
  });

  it("invalidates when a patch arrives with no base snapshot", () => {
    const next = applyStreamEvent(
      INITIAL_CHAT_STREAM_STATE,
      evt(3, "statePatch", { streamingText: "early" })
    );
    expect(next.needsFreshSnapshot).toBe(true);
    expect(next.invalidatedReason).toBe("patch-without-base");
    expect(next.messages).toEqual([]);
  });

  it("invalidates on malformed deltas without clearing the transcript", () => {
    const state = bootstrap();
    const bad = applyStreamEvent(
      state,
      evt(1, "statePatch", { messagesDelta: { upsert: [{ noId: true }] } })
    );
    expect(bad.needsFreshSnapshot).toBe(true);
    expect(bad.invalidatedReason).toBe("malformed-messages-delta");
    expect(bad.messages.map((m) => m.id)).toEqual(["m1", "m2"]);
  });

  it("blocks malformed snapshots instead of clearing the transcript", () => {
    const state = bootstrap();
    const bad = applyStreamEvent(state, evt(1, "state", { runtimeInstanceId: "rt-1" }));
    expect(bad.needsFreshSnapshot).toBe(true);
    expect(bad.invalidatedReason).toBe("malformed-snapshot");
    expect(bad.messages.map((m) => m.id)).toEqual(["m1", "m2"]);
  });

  it("advances the index on notification frames without touching transcript state", () => {
    const state = bootstrap();
    const next = applyStreamEvent(state, evt(1, "sessionListUpdated", null));
    expect(next.lastDeliveryIndex).toBe(1);
    expect(next.messages.map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(next.needsFreshSnapshot).toBe(false);
  });

  it("recovers from invalidation on the next fresh snapshot", () => {
    const broken = applyStreamEvent(bootstrap(), evt(5, "statePatch", { streamingText: "x" }));
    expect(broken.needsFreshSnapshot).toBe(true);
    const recovered = applyStreamEvent(
      broken,
      evt(6, "state", snapshot({ messages: [msg("r1", 1)] }))
    );
    expect(recovered.needsFreshSnapshot).toBe(false);
    expect(recovered.invalidatedReason).toBeNull();
    expect(recovered.messages.map((m) => m.id)).toEqual(["r1"]);
  });
});

describe("full frames of the chat already shown", () => {
  const rows = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, index) => msg(`m${from + index}`, from + index));
  const frame = (index: number, sessionId: string, messages: WireMessage[], older: boolean) =>
    evt(index, "state", snapshot({ sessionId, messages, transcriptOlderAvailable: older }));
  const loaded = (): ChatStreamState => {
    const state = applyStreamEvent(INITIAL_CHAT_STREAM_STATE, frame(0, "a", rows(5, 8), true));
    return { ...state, messages: rows(1, 8), transcriptOlderAvailable: false };
  };

  it("keeps the older rows the frame's window leaves out", () => {
    const next = applyStreamEvent(loaded(), frame(1, "a", rows(6, 9), true));
    expect(next.messages.map((m) => m.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(next.transcriptOlderAvailable).toBe(false);
  });

  it("does not bring back rows deleted inside the window", () => {
    const next = applyStreamEvent(loaded(), frame(1, "a", rows(5, 6), true));
    expect(next.messages.map((m) => m.order)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("drops rows that no longer reach the window, and another chat's rows", () => {
    const gap = applyStreamEvent(loaded(), frame(1, "a", rows(20, 22), true));
    expect(gap.messages.map((m) => m.order)).toEqual([20, 21, 22]);
    expect(gap.transcriptOlderAvailable).toBe(true);
    const other = applyStreamEvent(loaded(), frame(1, "b", rows(6, 7), false));
    expect(other.messages.map((m) => m.order)).toEqual([6, 7]);
  });
});
