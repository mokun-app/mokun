import { describe, expect, it } from "vitest";

import { AgentStore } from "./agent-store.js";
import { stripPlanApprovalMarkersState } from "./agent-store-assistant-reducers.js";
import type { AgentState } from "../../contracts/agent-state.js";
import type { StoreMessage } from "../../contracts/store-message.js";

describe("plan-approval marker stripping", () => {
  it("strips only marked rows, keeps identity elsewhere and is idempotent", () => {
    const marked: StoreMessage = {
      id: "plan-1",
      order: 1,
      role: "assistant",
      text: "Plan: …",
      createdAt: 1,
      planApproval: true
    };
    const plain: StoreMessage = {
      id: "user-1",
      order: 2,
      role: "user",
      text: "go",
      createdAt: 2
    };
    const state = { messages: [marked, plain] } as AgentState;
    const next = stripPlanApprovalMarkersState(state);
    expect(next.messages[0]).not.toHaveProperty("planApproval");
    expect(next.messages[1]).toBe(plain);
    expect(stripPlanApprovalMarkersState(next)).toBe(next);
  });
});

describe("AgentStore discarded assistant preservation", () => {
  it("commits visible streaming text and reasoning instead of dropping it", () => {
    const store = new AgentStore();
    store.setStreamingText("Gute Frage, ich schaue kurz nach.");
    store.setStreamingReasoning("I should search the web.");

    store.preserveDiscardedAssistantMessage();

    const last = store.getState().messages.at(-1);
    expect(last?.role).toBe("assistant");
    expect(last?.text).toBe("Gute Frage, ich schaue kurz nach.");
    expect(last?.reasoning).toBe("I should search the web.");
    expect(store.getState().streamingText).toBeNull();
    expect(store.getState().streamingReasoning).toBeNull();
    expect(store.getState().generating).toBe(true);
  });

  it("does not remove an already committed assistant message", () => {
    const store = new AgentStore();
    store.applyAssistantMessage("Visible answer", "main", "visible thought");

    store.preserveDiscardedAssistantMessage();

    const assistantMessages = store
      .getState()
      .messages.filter((message) => message.role === "assistant");
    expect(assistantMessages).toHaveLength(1);
    expect(assistantMessages[0]?.text).toBe("Visible answer");
    expect(assistantMessages[0]?.reasoning).toBe("visible thought");
  });
});

describe("AgentStore tool failures", () => {
  it("persists dual-channel modelText separately from display summary", () => {
    const store = new AgentStore();
    store.applyToolMessage(
      "**Search** 2 hits",
      "workspace_search",
      "call-search",
      undefined,
      undefined,
      undefined,
      undefined,
      "path/a.ts:1: foo\npath/b.ts:2: bar"
    );
    const tool = store.getState().messages.find((m) => m.toolCallId === "call-search");
    expect(tool?.text).toBe("**Search** 2 hits");
    expect(tool?.modelText).toContain("path/a.ts");
  });
  it("anchors assistant reasoning before streamed tool placeholders", () => {
    const store = new AgentStore();
    store.commitStreamingTurnStub("", "Need to read the file first.");
    store.applyToolMessage("⚙ Reading src/app.ts...", "workspace_read", "call-1");

    const messages = store.getState().messages;
    const assistant = messages.find((message) => message.role === "assistant");
    const tool = messages.find((message) => message.role === "tool");
    expect(assistant?.reasoning).toBe("Need to read the file first.");
    expect(assistant!.order).toBeLessThan(tool!.order);
  });

  it("projects a tool preview and result into one call record", () => {
    const store = new AgentStore();
    store.applyToolMessage("⚙ Reading src/app.ts...", "workspace_read", "call-1");
    store.applyToolMessage("export const app = true;", "workspace_read", "call-1");
    const messages = store
      .getState()
      .messages.filter((message) => message.role === "tool" && message.toolCallId === "call-1");
    expect(messages).toHaveLength(1);
    expect(messages[0]?.text).toBe("export const app = true;");
  });

  it("marks compact formatted tool failures as errors", () => {
    const store = new AgentStore();
    store.applyToolMessage(
      "[✗] Browser verify failed — right moved left",
      "workspace_browser_verify"
    );
    expect(store.getState().messages.at(-1)?.isError).toBe(true);
  });

  it("marks policy BLOCKED tool results as errors (not silent Edited)", () => {
    const store = new AgentStore();
    store.applyToolMessage(
      "[BLOCKED: EDIT RECOVERY] Precision edit `workspace_replace` is disabled after repeated failures. Use workspace_create / workspace_append (chunked) instead.",
      "workspace_replace"
    );
    expect(store.getState().messages.at(-1)?.isError).toBe(true);
  });

  it("persists bounded structured partial outcomes without marking them failed", () => {
    const store = new AgentStore();
    store.applyToolMessage("Created document", "create_document", "call-1", undefined, undefined, {
      status: "ok_partial",
      fidelity: {
        requested: { tables: 2 },
        delivered: { tables: 1 },
        dropped: [{ what: "table", why: "invalid rows", remedy: "retry" }],
        normalizations: []
      }
    });
    const message = store.getState().messages.at(-1);
    expect(message?.isError).toBe(false);
    expect(message?.toolOutcome?.status).toBe("ok_partial");
  });

  it("does not mark structured ok outcomes as errors when display chrome says Failed", () => {
    const store = new AgentStore();
    store.applyToolMessage(
      "Failed: Edit failed",
      "workspace_replace",
      "call-1",
      undefined,
      undefined,
      {
        status: "ok"
      }
    );
    expect(store.getState().messages.at(-1)?.isError).toBe(false);
  });

  it("marks structured check failure as error even when invocation outcome is ok", () => {
    const store = new AgentStore();
    const raw = JSON.stringify({
      success: false,
      error: "Console errors detected.",
      summary: "Browser verify failed — ROOT CAUSE: ellipse arity"
    });
    store.applyToolMessage(
      "Failed: Browser verify failed — ROOT CAUSE: ellipse arity",
      "workspace_browser_verify",
      "call-verify",
      undefined,
      undefined,
      { status: "ok" },
      undefined,
      raw
    );
    expect(store.getState().messages.at(-1)?.isError).toBe(true);
  });

  it("recognizes legacy ok:false results", () => {
    const store = new AgentStore();
    store.applyToolMessage('{"ok":false,"error":"blocked"}', "slice_plan");
    expect(store.getState().messages.at(-1)?.isError).toBe(true);
  });
});

describe("AgentStore todo settling", () => {
  const todos = [
    { id: "todo-1", content: "Read the notes", status: "completed" as const },
    { id: "todo-2", content: "Build game.html", status: "in_progress" as const },
    { id: "todo-3", content: "Add health pickups", status: "pending" as const }
  ];

  it("leaves the plan as the model wrote it when the answer commits", () => {
    const store = new AgentStore({ todos });
    store.applyAssistantMessage("Done.", "main");
    expect(store.getState().todos).toBe(todos);
  });

  it.each(["stopped", "failed"] as const)(
    "returns the in-progress item to pending when the run is %s",
    (phase) => {
      const store = new AgentStore({ todos });
      store.setGenerationOutcome(phase);
      expect(store.getState().todos.map((todo) => todo.status)).toEqual([
        "completed",
        "pending",
        "pending"
      ]);
    }
  );
});

describe("AgentStore toolCallLifecycleLog", () => {
  it("reprojects records from the append-only log after a crash-style map clear", () => {
    const store = new AgentStore({ messages: [] });
    store.applyToolCallLifecycle({
      type: "created",
      id: "call-1",
      toolName: "workspace_read",
      arguments: "{}",
      at: 1
    });
    store.applyToolCallLifecycle({ type: "started", id: "call-1", at: 2 });
    store.applyToolCallLifecycle({
      type: "finished",
      id: "call-1",
      result: "ok",
      at: 3
    });

    expect(store.getState().toolCallRecords).toHaveLength(1);
    expect(store.getState().toolCallRecords[0]?.status).toBe("finished");
    expect(store.getState().toolCallLifecycleLog).toHaveLength(3);

    // Crash-style loss of the live projection — log must survive.
    store.clearToolCallRecords();
    expect(store.getState().toolCallRecords).toEqual([]);
    expect(store.getState().toolCallLifecycleLog).toHaveLength(3);

    store.reprojectToolCallRecordsFromLog();
    expect(store.getState().toolCallRecords).toEqual([
      {
        id: "call-1",
        toolName: "workspace_read",
        arguments: "{}",
        status: "finished",
        createdAt: 1,
        startedAt: 2,
        finishedAt: 3,
        result: "ok"
      }
    ]);
  });
});
