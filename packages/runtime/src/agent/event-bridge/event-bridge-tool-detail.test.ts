import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { AgentEventBridge } from "./agent-event-bridge.js";
import { AgentStore } from "../store/agent-store.js";
import type { AgentEventHandler, AnyAgentEvent, EventSubscription } from "../events.js";

class FakeOrchestrator {
  private handler: AgentEventHandler | null = null;
  on(handler: AgentEventHandler): EventSubscription {
    this.handler = handler;
    return { unsubscribe: () => (this.handler = null) };
  }
  emit(event: AnyAgentEvent): void {
    this.handler?.(event);
  }
  getQaGateState(): undefined {
    return undefined;
  }
  getEvidenceLedger(): undefined {
    return undefined;
  }
  getSlicePlanActive(): boolean {
    return false;
  }
}

function harness() {
  const store = new AgentStore({ messages: [] });
  const orchestrator = new FakeOrchestrator();
  new AgentEventBridge(orchestrator as never, store, 0, {}, undefined, undefined, null).attach();
  return { store, orchestrator };
}

const messageOf = (store: AgentStore, id: string) =>
  store.getState().messages.find((m) => m.toolCallId === id);

describe("tool message detail", () => {
  it("takes the airlock's detail, derives one for results that skipped it, and keeps it off the step", () => {
    const { store, orchestrator } = harness();
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "browser",
      toolCallId: "call-nav",
      output: JSON.stringify({
        success: true,
        action: "navigate",
        url: "https://a.test/",
        title: "A"
      }),
      detail: { output: { preview: "from the airlock", truncated: false } }
    });
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "browser",
      toolCallId: "call-derived",
      output: JSON.stringify({
        success: true,
        action: "navigate",
        url: "https://b.test/",
        title: "B"
      })
    });
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "shell_exec",
      toolCallId: "call-fail",
      arguments: '{"command":"make"}',
      output: "Error: command exited with code 2\nmake: *** no rule",
      outcome: { ok: false, status: "error" } as never
    });
    expect(messageOf(store, "call-nav")?.presentation?.detail?.output?.preview).toBe(
      "from the airlock"
    );
    expect(messageOf(store, "call-derived")?.presentation?.detail?.facts?.[0]?.value).toBe(
      "https://b.test/"
    );
    const failed = messageOf(store, "call-fail")?.presentation?.detail;
    expect(failed?.failure).toBe("command exited with code 2\nmake: *** no rule");
    const steps = store.getState().liveTurnPresentation?.steps ?? [];
    expect(JSON.stringify(steps)).not.toContain("from the airlock");
  });

  it("folds a settled browser stretch into a card that names the page and the picture", () => {
    const { store, orchestrator } = harness();
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    const call = (id: string, args: object, output: object) => {
      orchestrator.emit({
        type: "tool_call",
        orchestratorId: "main",
        toolName: "browser",
        toolCallId: id,
        arguments: JSON.stringify(args)
      });
      orchestrator.emit({
        type: "tool_result",
        orchestratorId: "main",
        toolName: "browser",
        toolCallId: id,
        arguments: JSON.stringify(args),
        output: JSON.stringify({ success: true, title: "Shop", ...output })
      });
    };
    call(
      "b1",
      { action: "navigate", url: "http://localhost:3000/" },
      { url: "http://localhost:3000/" }
    );
    call(
      "b2",
      { action: "click", target: { name: "Cart" } },
      { url: "http://localhost:3000/cart" }
    );
    const [first, second] = store.getState().liveTurnPresentation?.steps ?? [];
    expect(second?.browser?.foldedInto).toBe(first?.id);
    expect(first?.browser?.card).toMatchObject({
      count: 2,
      host: "localhost:3000",
      show: { url: "http://localhost:3000/cart" }
    });
  });
});

describe("a call the result calls off", () => {
  it("settles as cancelled with no failure and no body, its model guidance kept out of the card", () => {
    const { store, orchestrator } = harness();
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    const args = JSON.stringify({ question: "Which format?" });
    orchestrator.emit({
      type: "tool_call",
      orchestratorId: "main",
      toolName: "request_user_input",
      toolCallId: "call-ask",
      arguments: args
    });
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "request_user_input",
      toolCallId: "call-ask",
      arguments: args,
      output: JSON.stringify({
        success: false,
        cancelled: true,
        message: "The request was cancelled. Pick the safest path or explain the blocker."
      })
    });
    const presentation = messageOf(store, "call-ask")?.presentation;
    expect(presentation?.phase).toBe("cancelled");
    expect(presentation?.detail).toBeUndefined();
    const step = store
      .getState()
      .liveTurnPresentation?.steps.find((s) => s.toolName === "request_user_input");
    expect(step?.phase).toBe("cancelled");
  });
});

describe("tool card lines a guard wrote", () => {
  it("rides on the card with its catalog phrase and never in the output", () => {
    const { store, orchestrator } = harness();
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    const note = {
      key: "result.provenance.reused",
      args: { source: { key: "text", args: { text: "https://a.test/p" } } }
    };
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "workspace_create",
      toolCallId: "call-write",
      arguments: '{"path":"tests/a.py","content":"x"}',
      output: "Created tests/a.py",
      displayActions: ["Taken from https://a.test/p"],
      displayActionPhrases: [note]
    });
    const message = messageOf(store, "call-write");
    expect(message?.presentation?.actions).toEqual(["Taken from https://a.test/p"]);
    expect(message?.presentation?.phrases?.actions).toEqual([note]);
    expect(message?.text).not.toContain("Taken from");
  });

  it("settles a test run with failed tests as a done step that asks for a look", () => {
    const root = makeTempDirSync("mokun-test-run-");
    writeFileSync(join(root, "tint_test.go"), "package tint\n");
    const store = new AgentStore({ messages: [] });
    const orchestrator = new FakeOrchestrator();
    new AgentEventBridge(orchestrator as never, store, 0, {}, undefined, root, null).attach();
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "tool_call",
      orchestratorId: "main",
      toolName: "shell_exec",
      toolCallId: "call-tests",
      arguments: '{"command":"go test ./..."}'
    } as never);
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "shell_exec",
      toolCallId: "call-tests",
      output:
        "Error: command exited with code 1\n--- FAIL: TestMix (0.00s)\n    tint_test.go:3: got 1, want 2\nFAIL\n",
      outcome: { ok: false, status: "error" } as never
    });
    const message = messageOf(store, "call-tests");
    expect(message?.isError).toBe(false);
    expect(message?.presentation).toMatchObject({
      phase: "completed",
      tone: "warning",
      title: "1 test failed",
      subtitle: "go test ./..."
    });
    expect(message?.presentation?.detail?.checks).toEqual([
      {
        label: "TestMix",
        passed: false,
        note: "got 1, want 2",
        place: "tint_test.go:3",
        url: `${pathToFileURL(join(root, "tint_test.go")).href}#L3`
      }
    ]);
    const step = store
      .getState()
      .liveTurnPresentation?.steps.find((entry) => entry.toolCallId === "call-tests");
    expect(step).toMatchObject({ phase: "completed", tone: "warning" });
  });

  it("settles a command the user stopped as stopped, open to what it printed", () => {
    const store = new AgentStore({ messages: [] });
    const orchestrator = new FakeOrchestrator();
    new AgentEventBridge(orchestrator as never, store, 0, {}).attach();
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "tool_call",
      orchestratorId: "main",
      toolName: "shell_exec",
      toolCallId: "call-watch",
      arguments: '{"command":"npm test -- --watch"}'
    } as never);
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "shell_exec",
      toolCallId: "call-watch",
      output: JSON.stringify({
        success: false,
        cancelled: true,
        stopped_by_user: true,
        message: "The user stopped this command.",
        output_tail: "12 tests passed"
      })
    } as never);
    const message = messageOf(store, "call-watch");
    expect(message?.isError).toBe(false);
    expect(message?.presentation).toMatchObject({
      phase: "cancelled",
      outcome: "stopped by you",
      detail: { output: { preview: "12 tests passed" } }
    });
    expect(message?.presentation?.detail?.failure).toBeUndefined();
  });
});
