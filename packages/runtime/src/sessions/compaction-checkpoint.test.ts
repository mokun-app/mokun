import { describe, expect, it } from "vitest";

import { AgentEventBridge } from "../agent/event-bridge/agent-event-bridge.js";
import { AgentStore } from "../agent/store/agent-store.js";
import {
  latestCompletedCheckpoint,
  locateCheckpointBoundary,
  retainedAnchorsOf
} from "./compaction-checkpoint.js";
import { AgentEventEmitter } from "../agent/events.js";
import { HistoryManager } from "../agent/orchestrator/history/history-manager.js";
import { isContextBridgeMessage } from "../agent/turn/history/history-manager-types.js";
import { restoreSessionMessages } from "./session-restore.js";
import {
  isModelVisibleStoreMessage,
  resolveHistoryAfterConversationTruncate,
  toProviderHistoryMessages
} from "../agent/history-utils.js";
import type { ProviderMessage } from "../provider/openai-compatible-gateway.js";

const TURNS = 20;

/** One conversation, written to the store and to model history the way a live run does. */
function runConversation(): {
  store: AgentStore;
  history: HistoryManager;
  emitter: AgentEventEmitter;
} {
  const emitter = new AgentEventEmitter();
  const store = new AgentStore({ messages: [] });
  const bridge = new AgentEventBridge(emitter as never, store, 0, {}, undefined, undefined, null);
  bridge.attach();
  const history = new HistoryManager(
    "test",
    emitter,
    {
      async *streamChatCompletion() {
        yield {
          choices: [{ index: 0, delta: { content: "## Goal\n- ship" }, finish_reason: null }]
        };
        yield { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };
      }
    } as never,
    async (role) => ({ role, modelId: "test-model", source: "default" as const }),
    1
  );
  history.setHistory([]);
  for (let i = 0; i < TURNS; i += 1) {
    const callId = `call-${i}`;
    const toolCall = {
      id: callId,
      type: "function" as const,
      function: { name: "workspace_read", arguments: `{"path":"src/file-${i}.ts"}` }
    };
    store.applyUserMessage(`request ${i} ${"x".repeat(200)}`);
    history.addMessage({ role: "user", content: `request ${i} ${"x".repeat(200)}` });
    store.applyAssistantMessage("", undefined, undefined, [toolCall]);
    history.addMessage({ role: "assistant", content: "", tool_calls: [toolCall] });
    store.applyToolMessage(
      "read ok",
      "workspace_read",
      callId,
      undefined,
      undefined,
      undefined,
      undefined,
      `file body ${i}`
    );
    history.addMessage({ role: "tool", content: `file body ${i}`, tool_call_id: callId });
    store.applyAssistantMessage(`answer ${i} ${"y".repeat(200)}`);
    history.addMessage({ role: "assistant", content: `answer ${i} ${"y".repeat(200)}` });
  }
  return { store, history, emitter };
}

async function compact(history: HistoryManager, trigger: "auto" | "manual" = "auto") {
  return history.maybeCompactHistory("main", 1, {
    trigger,
    force: true,
    tokenPressure: true,
    bypassEpochGate: true,
    keepRecentTurns: 4
  });
}

describe("compaction checkpoint row", () => {
  it("turns the activity pulse and the bridge commit into one completed row", async () => {
    const { store, history } = runConversation();
    const result = await compact(history, "manual");
    expect(result.compacted).toBe(true);

    const rows = store.getState().messages.filter((m) => m.noticeKind === "context_compacted");
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.compaction).toMatchObject({
      status: "completed",
      trigger: "manual",
      summary: result.summary
    });
    expect(row.compaction?.boundaryOrder).toBeTypeOf("number");
    const replaced = row.compaction?.replacedMessages;
    expect(replaced).toBeGreaterThan(0);
    expect(row.text).toBe(
      `Context compacted · ${replaced} ${replaced === 1 ? "message" : "messages"}`
    );
    expect(row.noticeArgs).toEqual({ status: "completed", replacedMessages: replaced });
    expect(row.compaction?.digest?.length).toBeGreaterThan(0);
  });

  it("points the boundary at the first stored message the live history kept", async () => {
    const { store, history } = runConversation();
    await compact(history);

    const live = history.getHistory();
    expect(isContextBridgeMessage(live[0])).toBe(true);
    const firstKept = live.find((m) => m.role !== "system")!;
    const checkpoint = latestCompletedCheckpoint(store.getState().messages)!;
    const boundary = store.getState().messages.find((m) => m.order === checkpoint.boundaryOrder)!;
    // The kept window starts at a user or assistant message; the stored twin has the same text.
    expect(String(firstKept.content)).toContain(boundary.text.slice(0, 40));
  });

  it("fails an open row when the pulse ends without a commit", () => {
    const { store, emitter } = runConversation();
    emitter.emit({
      type: "compaction_activity",
      orchestratorId: "test",
      active: true,
      trigger: "auto"
    });
    const open = store.getState().messages.find((m) => m.compaction)!;
    expect(open.compaction?.status).toBe("running");
    expect(open.text).toBe("Compacting context…");

    emitter.emit({ type: "compaction_activity", orchestratorId: "test", active: false });
    const settled = store.getState().messages.find((m) => m.compaction)!;
    expect(settled.compaction?.status).toBe("failed");
    expect(settled.id).toBe(open.id);
    expect(settled.text).toBe("Context compaction failed");
  });
});

describe("cold start from a checkpoint", () => {
  it("seeds [bridge] + the stored messages from the boundary, byte-equal to the live head", async () => {
    const { store, history } = runConversation();
    await compact(history);
    const live = history.getHistory();

    const seeded = toProviderHistoryMessages(store.getState(), 30);

    expect(seeded[0]).toEqual(live[0]);
    const liveBody = live.slice(1).map((m) => [m.role, m.tool_call_id ?? ""]);
    expect(seeded.slice(1).map((m) => [m.role, m.tool_call_id ?? ""])).toEqual(liveBody);
    // Far fewer than the 80 stored messages: the older turns are in the bridge.
    expect(seeded.length).toBeLessThan(40);
  });

  it("survives a save/restore round trip (ids are re-minted, orders are not)", async () => {
    const { store, history } = runConversation();
    await compact(history);
    const stored = JSON.parse(JSON.stringify(store.getState().messages));

    const restored = restoreSessionMessages(stored, "restored");
    const seeded = toProviderHistoryMessages({ ...store.getState(), messages: restored }, 30);

    expect(seeded[0]).toEqual(history.getHistory()[0]);
    expect(seeded.length).toBeLessThan(40);
  });

  it("re-seats the request's user message when the kept window starts mid-request", () => {
    const { store } = runConversation();
    const messages = store.getState().messages;
    const lastUser = messages.findLast((m) => m.role === "user")!;
    const afterUser = messages.find((m) => m.order > lastUser.order)!;
    const withCheckpoint = [
      ...messages,
      {
        id: "cp",
        order: 9999,
        createdAt: 1,
        role: "system" as const,
        text: "Context compacted",
        noticeKind: "context_compacted" as const,
        compaction: {
          status: "completed" as const,
          trigger: "auto" as const,
          summary: "## Goal\n- ship",
          boundaryOrder: afterUser.order
        }
      }
    ];

    const seeded = toProviderHistoryMessages({ ...store.getState(), messages: withCheckpoint }, 30);

    expect(seeded[0]?.role).toBe("system");
    expect(seeded[1]).toMatchObject({ role: "user" });
    expect(String(seeded[1]?.content)).toContain(lastUser.text);
  });

  it("restores a row left running by a crash as failed", async () => {
    const { store } = runConversation();
    store.applyCompaction({ kind: "begin", trigger: "auto" });
    const stored = JSON.parse(JSON.stringify(store.getState().messages));

    const restored = restoreSessionMessages(stored, "r");
    const row = restored.find((m) => m.compaction)!;

    expect(row.compaction?.status).toBe("failed");
    expect(row.noticeArgs).toEqual({ status: "failed" });
    expect(row.text).toBe("Context compaction failed");
  });
});

describe("rewinding past a checkpoint", () => {
  async function compacted() {
    const conversation = runConversation();
    await compact(conversation.history);
    // One more exchange after the checkpoint, live in both places.
    const { store, history } = conversation;
    store.applyUserMessage("after the checkpoint");
    history.addMessage({ role: "user", content: "after the checkpoint" });
    store.applyAssistantMessage("fresh answer");
    history.addMessage({ role: "assistant", content: "fresh answer" });
    return conversation;
  }

  function truncateTo(
    conversation: Awaited<ReturnType<typeof compacted>>,
    cutAtUser: (text: string) => boolean
  ): ProviderMessage[] {
    const previous = conversation.store.getState().messages;
    const cut = previous.findIndex((m) => m.role === "user" && cutAtUser(m.text));
    const retained = previous.slice(0, cut);
    return resolveHistoryAfterConversationTruncate({
      liveHistory: conversation.history.getHistory(),
      retainedStoreMessages: retained,
      previousStoreMessages: previous,
      coldStartState: { ...conversation.store.getState(), messages: retained }
    });
  }

  it("keeps the live bridge and drops only the turns after the cut", async () => {
    const conversation = await compacted();
    const before = conversation.history.getHistory();

    const after = truncateTo(conversation, (text) => text === "after the checkpoint");

    expect(after[0]).toEqual(before[0]);
    expect(after).toEqual(before.slice(0, before.length - 2));
  });

  it("invalidates the bridge when the cut lands before the checkpoint", async () => {
    const conversation = await compacted();

    const after = truncateTo(conversation, (text) => text.startsWith("request 3 "));

    expect(after.some((m) => isContextBridgeMessage(m))).toBe(false);
    // Rebuilt from the retained transcript only: turns 0..2, nothing summarized.
    expect(after.filter((m) => m.role === "user")).toHaveLength(3);
    expect(JSON.stringify(after)).not.toContain("request 3 ");
  });

  it("does not trust a live bridge when the transcript before the cut is unknown", async () => {
    const conversation = await compacted();
    const retained = conversation.store.getState().messages.slice(0, 10);

    const after = resolveHistoryAfterConversationTruncate({
      liveHistory: conversation.history.getHistory(),
      retainedStoreMessages: retained,
      coldStartState: { ...conversation.store.getState(), messages: retained }
    });

    expect(after.some((m) => isContextBridgeMessage(m))).toBe(false);
  });
});

describe("boundary alignment", () => {
  it("ignores provider-only injections and an old re-seated brief", () => {
    const store = new AgentStore({ messages: [] });
    for (let i = 0; i < 12; i += 1) {
      store.applyUserMessage(`request ${i}`);
      store.applyAssistantMessage(`answer ${i}`);
    }
    const visible = store.getState().messages.filter(isModelVisibleStoreMessage);
    const retained: ProviderMessage[] = [
      { role: "user", content: "request 1" }, // re-seated brief, far back
      { role: "assistant", content: "answer 9" },
      { role: "user", content: "[DOC_CONTEXT] injected by the harness" },
      { role: "user", content: "request 10" },
      { role: "assistant", content: "answer 10" },
      { role: "user", content: "request 11" },
      { role: "assistant", content: "answer 11" }
    ];

    const order = locateCheckpointBoundary(retainedAnchorsOf(retained), visible);

    expect(visible.find((m) => m.order === order)?.text).toBe("answer 9");
  });

  it("gives up when fewer than half of the retained messages are stored", () => {
    const store = new AgentStore({ messages: [] });
    store.applyUserMessage("only this");
    const visible = store.getState().messages.filter(isModelVisibleStoreMessage);
    const retained: ProviderMessage[] = [
      { role: "user", content: "never stored" },
      { role: "assistant", content: "nor this" },
      { role: "user", content: "only this" }
    ];

    expect(locateCheckpointBoundary(retainedAnchorsOf(retained), visible)).toBeNull();
  });
});

describe("boundary alignment with a linked answer", () => {
  it("anchors on the answer as authored, not on its citation links", () => {
    const store = new AgentStore({ messages: [] });
    store.applyUserMessage("how high");
    store.applyAssistantMessage("Tide rises [1](<https://tides.example/table>) quickly.");
    store.applyUserMessage("next");
    const visible = store
      .getState()
      .messages.filter(isModelVisibleStoreMessage)
      .map((message) =>
        message.role === "assistant"
          ? { ...message, modelText: "Tide rises [1] quickly." }
          : message
      );
    const retained: ProviderMessage[] = [
      { role: "assistant", content: "Tide rises [1] quickly." },
      { role: "user", content: "next" }
    ];

    const order = locateCheckpointBoundary(retainedAnchorsOf(retained), visible);

    expect(order).toBe(visible[1]!.order);
    // Matched against the linked text the same rows lose the answer from the window.
    const linkedOnly = visible.map(({ modelText: _authored, ...message }) => message);
    expect(locateCheckpointBoundary(retainedAnchorsOf(retained), linkedOnly)).toBe(
      visible[2]!.order
    );
  });
});
