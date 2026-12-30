import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { IpcStateBroadcaster } from "./state-broadcaster.js";
import { PATCHABLE_STATE_KEYS, lightweightPatch } from "./state-patch.js";
import { createStateSnapshot as createStateSnapshotWith } from "./state-snapshot.js";
import type { StateSnapshot } from "./state-snapshot-types.js";
import {
  STATE_FRAME_HIGH_WATER_BYTES,
  STATE_FRAME_RESYNC_LOW_WATER_BYTES,
  STATE_FRAME_RESYNC_POLL_MS
} from "./state-frame-backpressure.js";
import { MAX_CUMULATIVE_STREAM_WIRE_CHARS } from "../agent/live-reasoning-rail.js";
import { fitStateFrameToSocketBudget } from "./transcript-viewport.js";
import {
  IPC_WEBSOCKET_MESSAGE_BYTE_BUDGET,
  MAX_CHAT_TEXT_WIRE_BYTES,
  TurnFidelityPlane
} from "./turn-fidelity-plane.js";
import { SnapshotWireCaches } from "./state-snapshot-cache.js";
import { broadcastFallbackPlane } from "./broadcast-fallback-plane.js";
import type { ProviderCatalogStatusRow } from "../models/provider-catalog-status.js";

const wireByDeps = new WeakMap<object, SnapshotWireCaches>();

/** A snapshot producer per deps object, as a server holds one. */
function createStateSnapshot(deps: Parameters<typeof createStateSnapshotWith>[0]) {
  let wire = wireByDeps.get(deps);
  if (!wire) wireByDeps.set(deps, (wire = new SnapshotWireCaches()));
  return createStateSnapshotWith(deps, wire);
}

describe("statePatch wire contract", () => {
  it("matches the shared contract file the Swift client asserts against", () => {
    // Both sides read contracts/agent-state-patchable-keys.json. Adding a key
    // here without adding it there (and to AgentStatePatchPlane) means the GUI
    // silently stops updating that field — this is the tripwire for that.
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
    const contract = JSON.parse(
      readFileSync(path.join(repoRoot, "contracts/agent-state-patchable-keys.json"), "utf8")
    ) as { keys: string[] };

    expect([...PATCHABLE_STATE_KEYS].sort()).toEqual([...contract.keys].sort());
  });
});

describe("IPC state broadcaster", () => {
  it("distinguishes an unchanged wire snapshot from a full-state fallback", () => {
    const snapshot = createSnapshot({});
    expect(lightweightPatch(snapshot, snapshot)).toEqual({});
    expect(lightweightPatch(null, snapshot)).toBeNull();
  });

  it("does not broadcast a full transcript for an unchanged store notification", () => {
    const state = createStoreState({});
    const diagnostics = { tools: [] };
    const send = vi.fn();
    const broadcaster = new IpcStateBroadcaster({
      getAvailableModels: () => ["model-a"],
      workspaceRoot: "/workspace",
      getWorkspaceSummary: () => "summary",
      agentController: { getToolDiagnostics: () => diagnostics },
      store: { getState: () => state }
    } as any);
    broadcaster.addClient({ readyState: 1, send } as any);
    expect(send).toHaveBeenCalledTimes(1);

    broadcaster.broadcastState();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("keeps two servers on different chats from invalidating each other's snapshot identity", () => {
    const attachment = (name: string) => ({ id: name, name, kind: "file" });
    const record = (id: string) => ({ id, name: "read_file", status: "done" });
    const windowChat = createLiveBroadcaster({
      sessionId: "chat-window",
      attachments: [attachment("a.txt")],
      toolCallRecords: [record("t1")]
    });
    const phoneChat = createLiveBroadcaster(
      {
        sessionId: "chat-phone",
        attachments: [attachment("b.txt")],
        toolCallRecords: [record("t2")]
      },
      {},
      "companion"
    );
    const windowClient = createClient();
    const phoneClient = createClient();
    windowChat.broadcaster.addClient(windowClient.ws);
    phoneChat.broadcaster.addClient(phoneClient.ws);

    for (let round = 0; round < 3; round += 1) {
      windowChat.broadcaster.broadcastState();
      phoneChat.broadcaster.broadcastState();
    }

    expect(windowClient.frames()).toHaveLength(1);
    expect(phoneClient.frames()).toHaveLength(1);
  });

  it("keeps a Mac path out of the error text a companion client reads", () => {
    const { broadcaster } = createLiveBroadcaster(
      {},
      { companionPathRoots: () => ({ roots: ["/Users/ada/work/atlas"], home: "/Users/ada" }) },
      "companion"
    );
    const phone = createClient();
    broadcaster.addClient(phone.ws);
    const local = createLiveBroadcaster({});
    const window = createClient();
    local.broadcaster.addClient(window.ws);

    const message = "read failed: /Users/ada/work/atlas/src/app.ts";
    broadcaster.broadcastError("provider", message);
    local.broadcaster.broadcastError("provider", message);

    const errorOf = (client: ReturnType<typeof createClient>): string =>
      client
        .raw()
        .map((raw) => JSON.parse(raw) as { type: string; message?: string })
        .find((frame) => frame.type === "runtimeError")?.message ?? "";
    expect(errorOf(phone)).not.toContain("/Users/ada");
    expect(errorOf(window)).toBe(message);
  });

  it("gives each client its UI language and keeps one patch baseline per language", () => {
    vi.useFakeTimers();
    try {
      const { state, broadcaster, notify } = createLiveBroadcaster({ streamingText: null });
      const english = createClient();
      const german = createClient();
      broadcaster.addClient(english.ws);
      broadcaster.addClient(german.ws, "de");
      expect(english.frames()[0]?.data.uiLocale).toBe("en");
      expect(german.frames()[0]?.data.uiLocale).toBe("de");

      state.streamingText = "Hallo";
      notify();
      vi.advanceTimersByTime(100);
      expect(english.streamingText()).toBe("Hallo");
      expect(german.streamingText()).toBe("Hallo");

      // The last client of a language leaves; the other language keeps patching.
      broadcaster.removeClient(german.ws);
      state.streamingText = "Hallo Welt";
      notify();
      vi.advanceTimersByTime(100);
      expect(english.streamingText()).toBe("Hallo Welt");
      expect(english.frames().at(-1)?.type).toBe("statePatch");
      expect(german.frames()).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("flushes a pending delta to existing clients before a new client moves the baseline", () => {
    vi.useFakeTimers();
    try {
      const { state, broadcaster, notify } = createLiveBroadcaster({ streamingText: "Hel" });
      const a = createClient();
      broadcaster.addClient(a.ws);
      expect(a.frames()).toEqual([expect.objectContaining({ type: "state" })]);

      // Store changed; the 50 ms broadcast is still pending when B connects.
      state.streamingText = "Hello";
      notify();
      const b = createClient();
      broadcaster.addClient(b.ws);

      expect(a.frames().at(-1)).toMatchObject({
        type: "statePatch",
        data: { streamingTextAppend: "lo" }
      });
      expect(b.frames()).toEqual([
        expect.objectContaining({
          type: "state",
          data: expect.objectContaining({ streamingText: "Hello" })
        })
      ]);

      // The flushed timer must not re-send; later growth reaches both clients.
      vi.advanceTimersByTime(100);
      state.streamingText = "Hello!";
      notify();
      vi.advanceTimersByTime(100);

      expect(a.streamingText()).toBe("Hello!");
      expect(b.streamingText()).toBe("Hello!");
      expect(a.frames()).toHaveLength(3);
      expect(b.frames()).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ships a change after a quiet interval on the next tick and spaces bursts by 50 ms", () => {
    vi.useFakeTimers();
    try {
      const { state, broadcaster, notify } = createLiveBroadcaster({ streamingText: "a" });
      const client = createClient();
      broadcaster.addClient(client.ws);
      vi.advanceTimersByTime(200);

      state.streamingText = "ab";
      notify();
      vi.advanceTimersByTime(0);
      expect(client.frames()).toHaveLength(2);

      // A burst right after is held to the 50 ms spacing, then coalesced.
      state.streamingText = "abc";
      notify();
      state.streamingText = "abcd";
      notify();
      vi.advanceTimersByTime(49);
      expect(client.frames()).toHaveLength(2);
      vi.advanceTimersByTime(1);
      expect(client.frames()).toHaveLength(3);
      expect(client.streamingText()).toBe("abcd");
    } finally {
      vi.useRealTimers();
    }
  });

  it("coalesces progress ticks requested from outside the store", () => {
    vi.useFakeTimers();
    try {
      const { broadcaster } = createLiveBroadcaster({ streamingText: "a" });
      broadcaster.addClient(createClient().ws);
      vi.advanceTimersByTime(200);
      const sent = vi.spyOn(broadcaster, "broadcastState");

      for (let tick = 0; tick < 12; tick++) broadcaster.scheduleBroadcast();
      vi.advanceTimersByTime(100);
      expect(sent).toHaveBeenCalledTimes(1);

      // A 4 Hz-and-faster stream costs the leading frame plus one trailing frame per 50 ms.
      sent.mockClear();
      for (let tick = 0; tick < 12; tick++) {
        broadcaster.scheduleBroadcast();
        vi.advanceTimersByTime(4);
      }
      vi.advanceTimersByTime(100);
      expect(sent).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps reasoning growth an append past the full-frame cap", () => {
    const { state, broadcaster } = createLiveBroadcaster({});
    const client = createClient();
    const long = "r".repeat(MAX_CUMULATIVE_STREAM_WIRE_CHARS + 5_000);
    (state as { streamingReasoning?: string }).streamingReasoning = long;
    broadcaster.addClient(client.ws);
    // The connect frame carries only the capped tail.
    const connect = client.frames()[0] as { data: { streamingReasoning: string } };
    expect(connect.data.streamingReasoning).toHaveLength(MAX_CUMULATIVE_STREAM_WIRE_CHARS);

    (state as { streamingReasoning?: string }).streamingReasoning = `${long}NEXT`;
    broadcaster.broadcastState();
    expect(client.frames().at(-1)).toMatchObject({
      type: "statePatch",
      data: { streamingReasoningAppend: "NEXT" }
    });

    // A rewrite still ships a full body — capped to the frame budget.
    (state as { streamingReasoning?: string }).streamingReasoning = `x${long}`;
    broadcaster.broadcastState();
    const replace = client.frames().at(-1) as { data: { streamingReasoning: string } };
    expect(replace.data.streamingReasoning).toHaveLength(MAX_CUMULATIVE_STREAM_WIRE_CHARS);
  });

  it("skips patches to a congested client and resyncs it with full state once drained", () => {
    vi.useFakeTimers();
    try {
      const { state, broadcaster } = createLiveBroadcaster({ streamingText: "a" });
      const slow = createClient();
      const fast = createClient();
      broadcaster.addClient(slow.ws);
      broadcaster.addClient(fast.ws);

      slow.ws.bufferedAmount = STATE_FRAME_HIGH_WATER_BYTES + 1;
      state.streamingText = "ab";
      broadcaster.broadcastState();
      state.streamingText = "abc";
      broadcaster.broadcastState();
      expect(slow.frames()).toHaveLength(1);
      expect(fast.streamingText()).toBe("abc");

      // Still above the low-water mark: keep waiting.
      slow.ws.bufferedAmount = STATE_FRAME_RESYNC_LOW_WATER_BYTES + 1;
      vi.advanceTimersByTime(STATE_FRAME_RESYNC_POLL_MS);
      expect(slow.frames()).toHaveLength(1);

      slow.ws.bufferedAmount = 0;
      vi.advanceTimersByTime(STATE_FRAME_RESYNC_POLL_MS);
      expect(slow.frames().at(-1)).toEqual(
        expect.objectContaining({
          type: "state",
          data: expect.objectContaining({ streamingText: "abc" })
        })
      );

      state.streamingText = "abcd";
      broadcaster.broadcastState();
      expect(slow.frames().at(-1)).toMatchObject({
        type: "statePatch",
        data: { streamingTextAppend: "d" }
      });
      expect(slow.streamingText()).toBe("abcd");
    } finally {
      vi.useRealTimers();
    }
  });

  it("numbers every frame: a patch names the revision it applies to and its chat", () => {
    const { state, broadcaster } = createLiveBroadcaster({ streamingText: "a" });
    const client = createClient();
    broadcaster.addClient(client.ws);
    state.streamingText = "ab";
    broadcaster.broadcastState();
    state.streamingText = "abc";
    broadcaster.broadcastState();

    const [full, first, second] = client.frames() as any[];
    expect(full).toMatchObject({ type: "state", rev: 1 });
    expect(first).toMatchObject({ type: "statePatch", rev: 2, baseRev: 1 });
    expect(second).toMatchObject({ type: "statePatch", rev: 3, baseRev: 2 });
    expect(second.sessionId).toBe(full.data.sessionId);
    expect(broadcaster.currentRevision()).toBe(3);
  });

  it("does not spend a revision on a no-op notification or a joining client", () => {
    const { state, broadcaster } = createLiveBroadcaster({ streamingText: "a" });
    const a = createClient();
    broadcaster.addClient(a.ws);
    broadcaster.broadcastState();
    expect(a.frames()).toHaveLength(1);

    state.streamingText = "ab";
    broadcaster.broadcastState();
    const b = createClient();
    broadcaster.addClient(b.ws);
    expect(b.frames()[0]).toMatchObject({ type: "state", rev: 2 });

    state.streamingText = "abc";
    broadcaster.broadcastState();
    expect(a.frames().at(-1)).toMatchObject({ type: "statePatch", rev: 3, baseRev: 2 });
    expect(b.frames().at(-1)).toMatchObject({ type: "statePatch", rev: 3, baseRev: 2 });
  });

  it("stamps a full-state fallback with a fresh revision and keeps revisions growing across a reconnect", () => {
    const { state, broadcaster } = createLiveBroadcaster({ streamingText: "a" });
    const client = createClient();
    broadcaster.addClient(client.ws);
    (state as { currentView: string }).currentView = "settings";
    broadcaster.broadcastState();
    expect(client.frames().at(-1)).toMatchObject({ type: "state", rev: 2 });

    broadcaster.removeClient(client.ws);
    expect(broadcaster.currentRevision()).toBeNull();
    const again = createClient();
    broadcaster.addClient(again.ws);
    expect(again.frames()[0]).toMatchObject({ type: "state", rev: 3 });
  });

  it("answers a resync with the baseline at the current revision, pending changes first", () => {
    vi.useFakeTimers();
    try {
      const { state, broadcaster, notify } = createLiveBroadcaster({ streamingText: "a" });
      const client = createClient();
      broadcaster.addClient(client.ws);
      state.streamingText = "ab";
      notify();
      broadcaster.resync(client.ws);

      const frames = client.frames() as any[];
      expect(frames.at(-2)).toMatchObject({ type: "statePatch", rev: 2, baseRev: 1 });
      expect(frames.at(-1)).toMatchObject({
        type: "state",
        rev: 2,
        data: { streamingText: "ab" }
      });
      state.streamingText = "abc";
      broadcaster.broadcastState();
      expect(client.frames().at(-1)).toMatchObject({ type: "statePatch", rev: 3, baseRev: 2 });
    } finally {
      vi.useRealTimers();
    }
  });

  it("creates lightweight patches for patchable state changes", () => {
    const previous = createSnapshot({ generating: false, streamingText: null });
    const next = { ...previous, generating: true, streamingText: "hello" };

    expect(lightweightPatch(previous, next)).toEqual({
      generating: true,
      streamingText: "hello"
    });
  });

  it("patches a viewport slide-out as an upsert without removing the old edge row", () => {
    const row = (n: number) => ({ id: `m${n}`, order: n, role: "assistant", text: `row ${n}` });
    const window = Array.from({ length: 5 }, (_, i) => row(i + 6));
    const previous = createSnapshot({ messages: window as never, transcriptOlderAvailable: true });
    const added = row(11);
    const next = {
      ...previous,
      messages: [...window.slice(1), added] as never
    };

    expect(lightweightPatch(previous, next)).toEqual({ messagesDelta: { upsert: [added] } });
    expect(lightweightPatch(previous, { ...next, transcriptOlderAvailable: false })).toMatchObject({
      messagesDelta: { upsert: [added], removeIds: ["m6"] }
    });
  });

  it("patches a composer queue change instead of a full transcript frame", () => {
    const previous = createSnapshot({ generating: true, composerQueue: [] });
    const item = { id: "q_1", text: "use port 4000", queuedAt: 1, steerable: true };
    expect(lightweightPatch(previous, { ...previous, composerQueue: [item] })).toEqual({
      composerQueue: [item]
    });
  });

  it("patches a todo update instead of a full transcript frame", () => {
    const previous = createSnapshot({ todos: [] });
    const todos = [{ id: "t1", content: "write tests", status: "in_progress" }];
    expect(lightweightPatch(previous, { ...previous, todos })).toEqual({ todos });
  });

  it("patches a permission ask and sends null when it is answered", () => {
    const previous = createSnapshot({ pendingPermission: undefined });
    const ask = {
      toolCallId: "call_1",
      toolName: "shell",
      reason: "run a command",
      presentation: {
        title: "Approval needed",
        subtitle: "shell",
        alwaysLabel: "Always",
        alwaysOptions: [],
        canAllow: true,
        refused: false,
        flagged: false
      }
    };
    const asked = { ...previous, pendingPermission: ask };
    expect(lightweightPatch(previous, asked)).toEqual({ pendingPermission: ask });
    expect(lightweightPatch(asked, { ...asked, pendingPermission: undefined })).toEqual({
      pendingPermission: null
    });
  });

  it("patches the placeholder theme a submit sets", () => {
    const previous = createSnapshot({ submitTopic: null });
    expect(lightweightPatch(previous, { ...previous, submitTopic: "bug" })).toEqual({
      submitTopic: "bug"
    });
  });

  it("ships streamingReasoning growth as an append delta", () => {
    const previous = createSnapshot({ streamingReasoning: "think" });
    const next = { ...previous, streamingReasoning: "thinking further" };

    expect(lightweightPatch(previous, next)).toEqual({
      streamingReasoningAppend: "ing further"
    });
  });

  it("ships cumulative streamingText growth as an append delta, including from empty", () => {
    const previous = createSnapshot({ streamingText: "" });
    expect(lightweightPatch(previous, { ...previous, streamingText: "Hello 🌍" })).toEqual({
      streamingTextAppend: "Hello 🌍"
    });
    expect(
      lightweightPatch(
        { ...previous, streamingText: "Hello 🌍" },
        { ...previous, streamingText: "Hello 🌍!" }
      )
    ).toEqual({ streamingTextAppend: "!" });
  });

  it("replaces streamingText on clear or non-prefix rewrite", () => {
    const previous = createSnapshot({ streamingText: "old 🌍" });
    expect(lightweightPatch(previous, { ...previous, streamingText: null })).toEqual({
      streamingText: null
    });
    expect(lightweightPatch(previous, { ...previous, streamingText: "fresh" })).toEqual({
      streamingText: "fresh"
    });
  });

  it("replaces streamingReasoning on clear or non-prefix rewrite", () => {
    const previous = createSnapshot({ streamingReasoning: "think" });
    expect(lightweightPatch(previous, { ...previous, streamingReasoning: null })).toEqual({
      streamingReasoning: null
    });
    expect(lightweightPatch(previous, { ...previous, streamingReasoning: "other" })).toEqual({
      streamingReasoning: "other"
    });
  });

  it("falls back to a full state message when non-patchable state changes", () => {
    const previous = createSnapshot({ sessionId: "old" });
    const next = createSnapshot({ sessionId: "new" });

    expect(lightweightPatch(previous, next)).toBeNull();
  });

  it("projects the chat's own thinking level and sends a change of it as a full frame", () => {
    const state: Record<string, unknown> = createStoreState({});
    const deps = {
      getAvailableModels: () => ["model-a"],
      workspaceRoot: "/workspace",
      getWorkspaceSummary: () => "summary",
      agentController: { getToolDiagnostics: () => ({ tools: [] }) },
      store: { getState: () => state }
    } as any;
    const before = createStateSnapshot(deps);
    expect(before.chatThinkingMode).toBeNull();
    state.chatThinkingMode = "high";
    const after = createStateSnapshot(deps);
    expect(after.chatThinkingMode).toBe("high");
    expect(lightweightPatch(before, after)).toBeNull();
  });

  it("projects the effective thinking level: the stored choice if the model offers it, else its default", () => {
    const state: Record<string, unknown> = createStoreState({});
    state.activeModel = "claude-opus-4-1";
    let appMode = "high";
    const deps = {
      getAvailableModels: () => ["claude-opus-4-1"],
      workspaceRoot: "/workspace",
      getWorkspaceSummary: () => "summary",
      getSettings: () => ({ chatThinkingMode: appMode }),
      agentController: { getToolDiagnostics: () => ({ tools: [] }) },
      store: { getState: () => state }
    } as any;
    const offered = createStateSnapshot(deps);
    expect(offered.chatThinkingCapabilities.levels.map((l) => l.id)).toContain(
      offered.chatThinkingEffective
    );
    appMode = "no-such-level";
    const clamped = createStateSnapshot(deps);
    expect(clamped.chatThinkingEffective).toBe(clamped.chatThinkingCapabilities.defaultLevelId);
    appMode = "auto";
    state.chatThinkingMode = "no-such-level";
    expect(createStateSnapshot(deps).chatThinkingEffective).toBe(
      clamped.chatThinkingCapabilities.defaultLevelId
    );
  });

  it("projects the level remembered for the chat's model over the app setting", () => {
    const state: Record<string, unknown> = createStoreState({});
    state.activeModel = "claude-opus-4-1";
    state.activeProvider = "anthropic";
    const settings = {
      chatThinkingMode: "high",
      chatThinkingModeByModel: { "anthropic|claude-opus-4-1": "off" }
    };
    const deps = {
      getAvailableModels: () => ["claude-opus-4-1", "claude-sonnet-4-5"],
      workspaceRoot: "/workspace",
      getWorkspaceSummary: () => "summary",
      getSettings: () => settings,
      agentController: { getToolDiagnostics: () => ({ tools: [] }) },
      store: { getState: () => state }
    } as any;
    expect(createStateSnapshot(deps).chatThinkingEffective).toBe("off");
    state.activeModel = "claude-sonnet-4-5";
    expect(createStateSnapshot(deps).chatThinkingEffective).not.toBe("off");
  });

  it("merges the activity of chats another runtime hosts, its own rows winning", () => {
    const state: Record<string, unknown> = createStoreState({ sessionId: "chat-a" });
    const flags = { generating: true, phase: "running", pendingUserInput: false };
    const deps = {
      getAvailableModels: () => ["model-a"],
      workspaceRoot: "/workspace",
      getWorkspaceSummary: () => "summary",
      agentController: { getToolDiagnostics: () => ({ tools: [] }) },
      store: { getState: () => state },
      externalSessionActivity: () => ({
        "code-1": { ...flags, pendingPermission: true },
        "chat-a": { ...flags, pendingPermission: false, generating: true }
      })
    } as any;
    const snapshot = createStateSnapshot(deps);
    expect(snapshot.sessionActivity["code-1"]?.pendingPermission).toBe(true);
    expect(snapshot.sessionActivity["chat-a"]?.generating).toBe(false);
  });

  it("patches between two real snapshots when only patchable state moved", () => {
    // Regression: the other patch tests build `next` by spreading `previous`,
    // which shares every derived object reference. Production builds each
    // snapshot from scratch — a derived field rebuilt per call (thinking
    // capabilities, pending-interaction projections) made every broadcast fall
    // back to the full transcript.
    const state: Record<string, unknown> = createStoreState({ generating: true });
    const deps = {
      getAvailableModels: () => ["model-a"],
      workspaceRoot: "/workspace",
      getWorkspaceSummary: () => "summary",
      agentController: { getToolDiagnostics: () => diagnostics },
      store: { getState: () => state }
    } as any;
    const diagnostics = { tools: [] };

    const previous = createStateSnapshot(deps);
    state.streamingText = "hello";
    const next = createStateSnapshot(deps);

    expect(lightweightPatch(previous, next)).toEqual({ streamingText: "hello" });
  });

  it.each([true, false])(
    "never puts a declared untrustedInput on the wire (fidelity plane: %s)",
    (withPlane) => {
      const message = {
        id: "m1",
        order: 1,
        role: "user",
        text: "hi",
        untrustedInput: { text: "outside words" }
      };
      const state: Record<string, unknown> = createStoreState({ messages: [message] });
      const deps = {
        getAvailableModels: () => ["model-a"],
        workspaceRoot: "/workspace",
        getWorkspaceSummary: () => "summary",
        agentController: { getToolDiagnostics: () => ({ tools: [] }) },
        store: { getState: () => state },
        ...(withPlane ? { turnFidelity: new TurnFidelityPlane() } : {})
      } as any;
      const wire = JSON.stringify(createStateSnapshot(deps).messages);
      expect(wire).toContain("hi");
      expect(wire).not.toContain("outside words");
    }
  );

  it("keeps value-equal rebuilt store and controller values patchable", () => {
    // `getToolDiagnostics()` hands back a new object per prepareTools / MCP
    // refresh, the store a new `activeSkills` / `attachments` array per submit
    // or attachment-registry change — all unchanged on the wire.
    const state: Record<string, unknown> = createStoreState({
      generating: true,
      activeSkills: [{ id: "release-notes", name: "Release notes" }],
      attachments: [{ id: "att-1", name: "budget.xlsx" }]
    });
    let diagnostics: Record<string, unknown> = {
      profile: "code",
      visibleToolNames: ["workspace_read"],
      mcpServers: [{ name: "docs", toolCount: 3 }]
    };
    const deps = {
      getAvailableModels: () => ["model-a"],
      workspaceRoot: "/workspace",
      getWorkspaceSummary: () => "summary",
      agentController: { getToolDiagnostics: () => diagnostics },
      store: { getState: () => state }
    } as any;

    const previous = createStateSnapshot(deps);
    diagnostics = structuredClone(diagnostics);
    state.activeSkills = structuredClone(state.activeSkills);
    state.attachments = structuredClone(state.attachments);
    state.streamingText = "hello";
    const next = createStateSnapshot(deps);

    expect(next.toolDiagnostics).toBe(previous.toolDiagnostics);
    expect(next.activeSkills).toBe(previous.activeSkills);
    expect(next.attachments).toBe(previous.attachments);
    expect(lightweightPatch(previous, next)).toEqual({ streamingText: "hello" });

    diagnostics = { ...diagnostics, visibleToolNames: ["workspace_read", "workspace_write"] };
    const changed = createStateSnapshot(deps);
    expect(changed.toolDiagnostics).not.toBe(previous.toolDiagnostics);
    expect(lightweightPatch(next, changed)).toEqual({ toolDiagnostics: changed.toolDiagnostics });
  });

  it("ships the failure kind beside the notice only while the phase is failed", () => {
    const state: Record<string, unknown> = createStoreState({});
    const diagnostics = { tools: [] };
    const deps = {
      getAvailableModels: () => ["model-a"],
      workspaceRoot: "/workspace",
      getWorkspaceSummary: () => "summary",
      agentController: { getToolDiagnostics: () => diagnostics },
      store: { getState: () => state }
    } as any;

    const idle = createStateSnapshot(deps);
    state.generationPhase = "failed";
    state.generationNotice = "Modell entladen: Lade das Modell im Anbieter.";
    state.generationFailureKind = "model_unloaded";
    const failed = createStateSnapshot(deps);
    expect(failed.generationFailureKind).toBe("model_unloaded");
    expect(lightweightPatch(idle, failed)).toMatchObject({
      generationPhase: "failed",
      generationNotice: "Modell entladen: Lade das Modell im Anbieter.",
      generationFailureKind: "model_unloaded"
    });

    // A new run clears the phase and notice but leaves the stored kind behind.
    state.generationPhase = "working";
    state.generationNotice = undefined;
    const retry = createStateSnapshot(deps);
    expect(retry.generationFailureKind).toBeUndefined();
    expect(lightweightPatch(failed, retry)).toMatchObject({
      generationPhase: "working",
      generationNotice: null,
      generationFailureKind: null
    });
  });

  it("patches the context usage level together with the token count that moves it", () => {
    const state: Record<string, unknown> = createStoreState({
      contextTokens: 1_000,
      maxContextTokens: 10_000
    });
    const diagnostics = { tools: [] };
    const deps = {
      getAvailableModels: () => ["model-a"],
      workspaceRoot: "/workspace",
      getWorkspaceSummary: () => "summary",
      agentController: { getToolDiagnostics: () => diagnostics },
      store: { getState: () => state }
    } as any;

    const previous = createStateSnapshot(deps);
    expect(previous.contextUsageLevel).toBe("normal");
    state.contextTokens = 9_000;
    const next = createStateSnapshot(deps);

    expect(lightweightPatch(previous, next)).toEqual({
      contextTokens: 9_000,
      contextUsageLevel: "critical"
    });
  });

  it("patches messages via messagesDelta instead of a full state resync", () => {
    const state: Record<string, unknown> = createStoreState({});
    const diagnostics = { tools: [] };
    const deps = {
      getAvailableModels: () => ["model-a"],
      workspaceRoot: "/workspace",
      getWorkspaceSummary: () => "summary",
      agentController: { getToolDiagnostics: () => diagnostics },
      resolveChatProjectRoots: () => [],
      store: { getState: () => state }
    } as any;

    const previous = createStateSnapshot(deps);
    const existing = { id: "m0", order: 0, role: "system", text: "boot", createdAt: 0 };
    const added = { id: "m1", order: 1, role: "user", text: "hi", createdAt: 1 };
    state.messages = [existing, added];
    const next = createStateSnapshot(deps);

    expect(lightweightPatch(previous, next)).toEqual({
      messagesDelta: { upsert: [existing, { ...added, actions: ["edit", "fork"] }] }
    });
  });

  it("re-ships only the row whose actions changed when a new answer arrives", () => {
    const state: Record<string, unknown> = createStoreState({});
    const deps = {
      getAvailableModels: () => ["model-a"],
      workspaceRoot: "/workspace",
      getWorkspaceSummary: () => "summary",
      agentController: { getToolDiagnostics: () => ({ tools: [] }) },
      resolveChatProjectRoots: () => [],
      store: { getState: () => state }
    } as any;
    const user = { id: "u", order: 1, role: "user", text: "hi", createdAt: 1 };
    const first = { id: "a1", order: 2, role: "assistant", text: "yo", createdAt: 2 };
    state.messages = [user, first];
    const previous = createStateSnapshot(deps);
    const second = { id: "a2", order: 3, role: "assistant", text: "again", createdAt: 3 };
    state.messages = [user, first, second];
    const next = createStateSnapshot(deps);

    expect(lightweightPatch(previous, next)).toEqual({
      messagesDelta: {
        upsert: [
          { ...first, actions: ["fork"] },
          { ...second, actions: ["regenerate"] }
        ]
      }
    });
  });

  it("patches an append onto an existing transcript without reshipping prior rows", () => {
    const m0 = { id: "m0", order: 0, role: "user", text: "hi", createdAt: 0 };
    const previous = createSnapshot({ messages: [m0] });
    const m1 = { id: "m1", order: 1, role: "assistant", text: "yo", createdAt: 1 };
    const next = { ...previous, messages: [m0, m1], streamingText: "yo" };

    expect(lightweightPatch(previous, next)).toEqual({
      messagesDelta: { upsert: [m1] },
      streamingText: "yo"
    });
  });

  it("falls back to a full state message when messages cannot be diffed safely", () => {
    const a = { id: "a", order: 1, role: "user", text: "a", createdAt: 1 };
    const b = { id: "b", order: 2, role: "user", text: "b", createdAt: 2 };
    const previous = createSnapshot({ messages: [a, b] });
    const next = createSnapshot({ messages: [b, a] });

    expect(lightweightPatch(previous, next)).toBeNull();
  });

  it("reads late host values live, not from a deps-time snapshot", () => {
    // The boot scan and model discovery land after IPC deps are built; a
    // captured value kept clients on the boot placeholder forever.
    let summary = "";
    let models = ["active-model"];
    const deps = {
      getAvailableModels: () => models,
      workspaceRoot: "/workspace",
      getWorkspaceSummary: () => summary,
      agentController: { getToolDiagnostics: vi.fn(() => ({ tools: [] })) },
      store: { getState: () => createStoreState({}) }
    } as any;

    expect(createStateSnapshot(deps)).toMatchObject({
      workspaceSummary: "",
      availableModels: ["active-model"]
    });
    summary = "root: /workspace\ntree:\nREADME.md";
    models = ["active-model", "discovered-model"];
    expect(createStateSnapshot(deps)).toMatchObject({
      workspaceSummary: summary,
      availableModels: models
    });
  });

  it("carries the provider catalog rows as a patchable field, [] without a getter", () => {
    const row: ProviderCatalogStatusRow = {
      provider: "lmstudio",
      isDefault: true,
      state: "unreachable",
      modelCount: 2,
      catalogFetchedAt: 1_000,
      lastCheckedAt: 2_000,
      lastError: "connection refused",
      nextRetryAt: 32_000
    };
    let rows = [row];
    const storeState = createStoreState({});
    const deps = {
      getAvailableModels: () => ["model-a"],
      getProviderCatalogStatus: () => rows,
      workspaceRoot: "/workspace",
      getWorkspaceSummary: () => "summary",
      agentController: { getToolDiagnostics: vi.fn(() => ({ tools: [] })) },
      store: { getState: () => storeState }
    } as any;

    const before = createStateSnapshot(deps);
    expect(before.providerCatalogStatus).toEqual([
      expect.objectContaining({
        provider: "lmstudio",
        errorKind: "provider_unreachable",
        lastError: expect.not.stringContaining("connection refused")
      })
    ]);
    rows = [{ ...row, state: "ok", lastError: null, nextRetryAt: null }];
    const after = createStateSnapshot(deps);
    expect(after.providerCatalogStatus[0]?.state).toBe("ok");
    expect(lightweightPatch(before, after)).toEqual({
      providerCatalogStatus: after.providerCatalogStatus
    });
    expect(
      createStateSnapshot({ ...deps, getProviderCatalogStatus: undefined }).providerCatalogStatus
    ).toEqual([]);
  });

  it("carries the unavailable-model refs as a full-state field, [] without a getter", () => {
    let gone = [{ provider: "openrouter", model: "vendor/retired:free" }];
    const deps = {
      getAvailableModels: () => ["model-a"],
      getUnavailableModels: () => gone,
      workspaceRoot: "/workspace",
      getWorkspaceSummary: () => "summary",
      agentController: { getToolDiagnostics: vi.fn(() => ({ tools: [] })) },
      store: { getState: () => createStoreState({}) }
    } as any;

    const before = createStateSnapshot(deps);
    expect(before.unavailableModels).toEqual(gone);
    gone = [];
    const after = createStateSnapshot(deps);
    expect(after.unavailableModels).toEqual([]);
    expect(lightweightPatch(before, after)).toBeNull();
    expect(
      createStateSnapshot({ ...deps, getUnavailableModels: undefined }).unavailableModels
    ).toEqual([]);
  });

  it("strips resolver callbacks from pending interaction snapshots", () => {
    const snapshot = createStateSnapshot({
      getAvailableModels: () => ["model-a"],
      workspaceRoot: "/workspace",
      getWorkspaceSummary: () => "summary",
      agentController: { getToolDiagnostics: vi.fn(() => ({ tools: [] })) },
      store: {
        getState: () =>
          createStoreState({
            pendingPermission: {
              toolCallId: "tool-1",
              toolName: "shell_exec",
              reason: "Needs approval",
              command: "npm test",
              resolve: vi.fn()
            },
            pendingUserInput: {
              id: "input-1",
              question: "Pick one",
              options: [],
              allowFreeform: true,
              multiSelect: true,
              steps: [
                {
                  id: "step_1",
                  question: "Pick one",
                  options: [],
                  allowFreeform: true,
                  multiSelect: true
                }
              ],
              stepIndex: 0,
              collected: [],
              resolve: vi.fn()
            }
          })
      }
    } as any);

    expect(snapshot.pendingPermission).toEqual({
      toolCallId: "tool-1",
      toolName: "shell_exec",
      reason: "Needs approval",
      command: "npm test",
      presentation: {
        title: "Run this command?",
        subtitle: "",
        preview: "npm test",
        alwaysLabel: "Always allow",
        alwaysOptions: [],
        canAllow: true,
        refused: false,
        flagged: false
      }
    });
    expect(snapshot.pendingUserInput).toEqual({
      id: "input-1",
      question: "Pick one",
      options: [],
      allowFreeform: true,
      multiSelect: true,
      stepIndex: 0,
      stepCount: 1
    });
  });
});

function createSnapshot(overrides: Partial<StateSnapshot>): StateSnapshot {
  return {
    runtimeInstanceId: "test-instance",
    uiLocale: "en",
    messages: [],
    attachments: [],
    activeModel: "model-a",
    activeProvider: "lmstudio",
    chatThinkingMode: null,
    chatThinkingEffective: "auto",
    providerHealth: "ok",
    mcpConnected: 0,
    mcpTotal: 0,
    generating: false,
    generationPhase: "idle",
    generationNotice: undefined,
    generationFailureKind: undefined,
    composerQueue: [],
    submitTopic: null,
    talk: null,
    approvalMode: "accept-edits",
    canResumeGeneration: false,
    resumeUnavailableReason: undefined,
    activeSkills: undefined,
    activeSubAgents: [],
    todos: [],
    activeTodoObligationEpochId: null,
    isPaused: false,
    sessionId: "session-1",
    incognito: false,
    streamingText: null,
    streamingReasoning: null,
    liveTurnPresentation: null,
    toolCallRecords: [],
    transcriptOlderAvailable: false,
    harnessObservability: {
      normalizations: 0,
      fidelityWarnings: 0,
      verdictsAllow: 0,
      verdictsSteer: 0,
      verdictsRecoverableBlock: 0,
      verdictsDeny: 0,
      demotions: 0,
      rollbacks: 0,
      recoveryEvents: 0,
      evidenceRecords: 0
    },
    harnessInlineNotice: null,
    promptProgress: undefined,
    tokensPerSecond: undefined,
    cacheHitRatio: undefined,
    completionTokens: 0,
    isLoading: false,
    currentView: "chat",
    contextTokens: 0,
    maxContextTokens: 8192,
    contextWindowSource: "discovered",
    contextUsageLevel: "normal",
    contextBreakdown: null,
    activeTool: null,
    activeToolCallId: null,
    skillsVersion: 1,
    availableModels: ["model-a"],
    providerCatalogStatus: [],
    localEngine: null,
    connectedProviders: [],
    unavailableModels: [],
    modelChoices: [],
    workspaceSummary: "summary",
    workspaceRoot: "/workspace",
    workingCopyRoot: null,
    workspaceFilesRevision: 0,
    folderIndexProgress: null,
    designSystemImportProgress: null,
    workingFolder: null,
    companionMood: "idle",
    sessionChatMcpServers: [],
    memoryEnabled: true,
    pendingPermission: undefined,
    pendingUserInput: undefined,
    sessionActivity: {},
    unseenCompletions: [],
    gitStrip: null,
    browserPane: null,
    conversationOutline: null,
    agentsStatus: null,
    toolDiagnostics: {} as any,
    chatThinkingCapabilities: {
      controllable: false,
      levels: [],
      defaultLevelId: "auto",
      fastAvailable: false,
      autoAvailable: false,
      deepAvailable: false,
      helpText: "",
      discovered: false
    } as any,
    ...overrides
  };
}

function createStoreState(overrides: Record<string, unknown>) {
  return {
    messages: [],
    attachments: [],
    activeModel: "model-a",
    providerHealth: "ok",
    mcpConnected: 0,
    mcpTotal: 0,
    generating: false,
    generationPhase: "idle",
    generationNotice: undefined,
    chatAutoEnabled: undefined,
    activeSkills: undefined,
    activeSubAgents: [],
    todos: [],
    activeTodoObligationEpochId: null,
    isPaused: false,
    sessionId: "session-1",
    streamingText: null,
    streamingReasoning: null,
    liveTurnPresentation: null,
    toolCallRecords: [],
    transcriptOlderAvailable: false,
    harnessObservability: {
      normalizations: 0,
      fidelityWarnings: 0,
      verdictsAllow: 0,
      verdictsSteer: 0,
      verdictsRecoverableBlock: 0,
      verdictsDeny: 0,
      demotions: 0,
      rollbacks: 0,
      recoveryEvents: 0,
      evidenceRecords: 0
    },
    harnessInlineNotice: null,
    promptProgress: undefined,
    tokensPerSecond: undefined,
    cacheHitRatio: undefined,
    completionTokens: 0,
    isLoading: false,
    currentView: "chat",
    contextTokens: 0,
    maxContextTokens: 8192,
    activeTool: null,
    activeToolCallId: null,
    skillsVersion: 1,
    ...overrides
  };
}

describe("an oversized transcript row never costs the client its socket", () => {
  const row = (order: number, role: string, text: string) => ({
    id: `m${order}`,
    order,
    role,
    text,
    createdAt: order
  });
  const hugeAnswer = "Ein langer Absatz mit Inhalt. ".repeat(50_000);

  it("keeps a 1.5 MB newest row in the full frame as a bounded preview", () => {
    const { state, broadcaster } = createLiveBroadcaster(
      { messages: [row(1, "user", "frage"), row(2, "assistant", hugeAnswer)] },
      { turnFidelity: new TurnFidelityPlane() }
    );
    const fitted = fitStateFrameToSocketBudget(broadcaster.getStateSnapshot(), (data) =>
      JSON.stringify({ type: "state", data })
    );
    expect(state.messages).toHaveLength(2);
    const messages = fitted.snapshot.messages as Array<{ id: string; textDeferred?: boolean }>;
    // The preview alone fills the open-payload window; the question pages in on demand.
    expect(messages.map((message) => message.id)).toEqual(["m2"]);
    expect(messages[0]!.textDeferred).toBe(true);
    expect(fitted.snapshot.transcriptOlderAvailable).toBe(true);
    expect(Buffer.byteLength(fitted.json)).toBeLessThan(IPC_WEBSOCKET_MESSAGE_BYTE_BUDGET);
  });

  it("patches a big new row as a bounded preview, in one small frame", () => {
    const first = row(1, "user", "frage");
    const { state, broadcaster } = createLiveBroadcaster(
      { messages: [first] },
      { turnFidelity: new TurnFidelityPlane() }
    );
    const client = createClient();
    broadcaster.addClient(client.ws);
    state.messages = [first, row(2, "assistant", hugeAnswer)];
    broadcaster.broadcastState();

    const frame = client.frames().at(-1)!;
    expect(frame.type).toBe("statePatch");
    const upsert = frame.data.messagesDelta.upsert as Array<{
      text: string;
      textDeferred?: boolean;
    }>;
    expect(upsert).toHaveLength(1);
    expect(upsert[0]!.textDeferred).toBe(true);
    expect(Buffer.byteLength(upsert[0]!.text)).toBeLessThanOrEqual(MAX_CHAT_TEXT_WIRE_BYTES);
    expect(Buffer.byteLength(client.raw().at(-1)!)).toBeLessThan(IPC_WEBSOCKET_MESSAGE_BYTE_BUDGET);
  });

  it("sends the full state, never a statePatch over the clients' receive cap", () => {
    broadcastFallbackPlane.reset();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    // No fidelity plane: the row reaches the broadcaster unprojected, and it
    // alone is over the cap (a regression of the per-row bounds).
    const overCap = "x".repeat(IPC_WEBSOCKET_MESSAGE_BYTE_BUDGET + 1);
    const first = row(1, "user", "frage");
    const { state, broadcaster } = createLiveBroadcaster({ messages: [first] });
    const client = createClient();
    broadcaster.addClient(client.ws);
    state.messages = [first, row(2, "assistant", overCap)];
    broadcaster.broadcastState();

    expect(client.frames().filter((frame) => frame.type === "statePatch")).toHaveLength(0);
    const last = client.frames().at(-1)!;
    expect(last.type).toBe("state");
    // The newest row still ships — never an empty window.
    expect((last.data.messages as Array<{ id: string }>).map((message) => message.id)).toEqual([
      "m2"
    ]);
    expect(broadcastFallbackPlane.snapshot().byReason["patch_over_budget"]).toBe(1);
    warn.mockRestore();
  });
});

describe("the shell-safety verdict reaches the permission dialog", () => {
  /**
   * The warning is computed in the runtime and rendered in Swift; the snapshot
   * is the only thing between them, and it copies field by field. A field the
   * broadcaster does not know about exists nowhere the user can see it.
   */
  it("carries safetyWarning and safetyLevel into the snapshot", () => {
    const snapshot = createStateSnapshot({
      getAvailableModels: () => [],
      workspaceRoot: "/tmp",
      getWorkspaceSummary: () => "summary",
      agentController: { getToolDiagnostics: vi.fn(() => ({ tools: [] })) },
      store: {
        getState: () =>
          createStoreState({
            pendingPermission: {
              toolCallId: "tool-9",
              toolName: "shell_exec",
              reason: "rm -rf ~/Documents",
              command: "rm -rf ~/Documents",
              safetyWarning:
                "DESTRUCTIVE: this command performs a recursive delete OUTSIDE the project folder and cannot be undone.",
              safetyLevel: "destructive",
              resolve: vi.fn()
            }
          })
      }
    } as any);

    expect(snapshot.pendingPermission?.safetyLevel).toBe("destructive");
    expect(snapshot.pendingPermission?.safetyWarning).toContain("DESTRUCTIVE");
    // And no "trust for next time" offer travelled with it.
    expect(snapshot.pendingPermission?.suggestedPrefixes).toBeUndefined();
  });

  it("omits both fields for an ordinary command", () => {
    const snapshot = createStateSnapshot({
      getAvailableModels: () => [],
      workspaceRoot: "/tmp",
      getWorkspaceSummary: () => "summary",
      agentController: { getToolDiagnostics: vi.fn(() => ({ tools: [] })) },
      store: {
        getState: () =>
          createStoreState({
            pendingPermission: {
              toolCallId: "tool-10",
              toolName: "shell_exec",
              reason: "npm test",
              command: "npm test",
              resolve: vi.fn()
            }
          })
      }
    } as any);

    expect(snapshot.pendingPermission?.safetyWarning).toBeUndefined();
    expect(snapshot.pendingPermission?.safetyLevel).toBeUndefined();
  });
});

describe("agents state for a companion socket", () => {
  const status = {
    waiting: [{ sessionId: "s", agent: "a", title: "A", projectId: "", rememberRule: "WebFetch" }],
    unreadCount: 0,
    paused: false,
    nextRuns: [],
    agents: [],
    keepAlive: false,
    workspace: "/Users/me/secret"
  };
  const agents = { getAgentsStatus: () => status };

  it("is projected like the action route answers it, and untouched for the Mac app", () => {
    const phone = createLiveBroadcaster({}, { agents }, "companion").broadcaster.getStateSnapshot();
    expect(phone.agentsStatus).not.toHaveProperty("workspace");
    expect(phone.agentsStatus?.waiting[0]).not.toHaveProperty("rememberRule");
    const mac = createLiveBroadcaster({}, { agents }).broadcaster.getStateSnapshot();
    expect(mac.agentsStatus).toHaveProperty("workspace", "/Users/me/secret");
  });
});

describe("background tasks state", () => {
  it("rides a companion snapshot only", () => {
    const phone = createLiveBroadcaster({}, {}, "companion").broadcaster.getStateSnapshot();
    expect(phone.backgroundTasks).toEqual([]);
    const mac = createLiveBroadcaster({}).broadcaster.getStateSnapshot();
    expect(mac).not.toHaveProperty("backgroundTasks");
  });
});

function createLiveBroadcaster(
  overrides: Record<string, unknown>,
  extraDeps: Record<string, unknown> = {},
  tier: "local" | "companion" = "local"
) {
  const state: Record<string, unknown> = createStoreState(overrides);
  const diagnostics = { tools: [] };
  let listener: (() => void) | null = null;
  const broadcaster = new IpcStateBroadcaster(
    {
      ...extraDeps,
      getAvailableModels: () => ["model-a"],
      workspaceRoot: "/workspace",
      getWorkspaceSummary: () => "summary",
      agentController: { getToolDiagnostics: () => diagnostics },
      store: {
        getState: () => state,
        subscribe: (fn: () => void) => {
          listener = fn;
          return () => {
            listener = null;
          };
        }
      }
    } as any,
    tier
  );
  broadcaster.start();
  return { state, broadcaster, notify: () => listener?.() };
}

/** Fake socket that folds received frames the way a client would. */
function createClient() {
  const sent: string[] = [];
  const ws = { readyState: 1, bufferedAmount: 0, send: (data: string) => sent.push(data) };
  const frames = () => sent.map((raw) => JSON.parse(raw) as { type: string; data: any });
  const streamingText = () => {
    let text: string | null = null;
    for (const frame of frames()) {
      if (frame.type === "state") text = frame.data.streamingText;
      else if (frame.data.streamingText !== undefined) text = frame.data.streamingText;
      else if (frame.data.streamingTextAppend) text = (text ?? "") + frame.data.streamingTextAppend;
    }
    return text;
  };
  return { ws: ws as any, frames, streamingText, raw: () => sent };
}
