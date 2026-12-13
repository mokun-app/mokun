import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AgentEventBridge } from "./agent-event-bridge.js";
import { AgentStore } from "./agent-store.js";
import type { AgentEventHandler, AnyAgentEvent, EventSubscription } from "./events.js";

const parseCalls = vi.hoisted(() => ({ count: 0 }));

vi.mock("../tools/tool-arg-normalize.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../tools/tool-arg-normalize.js")>();
  return {
    ...actual,
    parseNormalizedToolArguments: (
      ...args: Parameters<typeof actual.parseNormalizedToolArguments>
    ) => {
      parseCalls.count += 1;
      return actual.parseNormalizedToolArguments(...args);
    }
  };
});

class FakeOrchestrator {
  private handler: AgentEventHandler | null = null;
  on(handler: AgentEventHandler): EventSubscription {
    this.handler = handler;
    return { unsubscribe: () => (this.handler = null) };
  }
  emit(event: AnyAgentEvent): void {
    this.handler?.(event);
  }
}

const BODY = "export const value = 1;\n".repeat(4_000);
const FULL_ARGS = JSON.stringify({ path: "src/generated.ts", content: BODY });

function harness() {
  const store = new AgentStore({ messages: [] });
  const orchestrator = new FakeOrchestrator();
  const bridge = new AgentEventBridge(
    orchestrator as never,
    store,
    0,
    {},
    undefined,
    undefined,
    null
  );
  bridge.attach();
  orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
  const stream = (args: string) =>
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      toolCalls: [
        { id: "call-w", type: "function", function: { name: "workspace_create", arguments: args } }
      ]
    });
  const step = () =>
    store.getState().liveTurnPresentation?.steps.find((s) => s.toolCallId === "call-w");
  const message = () => store.getState().messages.find((m) => m.toolCallId === "call-w");
  return { stream, step, message, bridge, orchestrator };
}

describe("streamed tool call presentation", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(1_000_000));
    parseCalls.count = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("parses a long growing write a bounded number of times and ends on the same presentation", () => {
    const streamed = harness();
    const chunk = 256;
    let emits = 0;
    for (let end = chunk; end < FULL_ARGS.length; end += chunk) {
      streamed.stream(FULL_ARGS.slice(0, end));
      vi.advanceTimersByTime(20);
      emits += 1;
    }
    streamed.stream(FULL_ARGS);
    const parsesWhileStreaming = parseCalls.count;
    expect(emits).toBeGreaterThan(300);
    expect(parsesWhileStreaming).toBeLessThan(emits / 4);

    const direct = harness();
    direct.stream(FULL_ARGS);

    const { startedAt: _a, ...streamedPresentation } = streamed.message()!.presentation!;
    const { startedAt: _b, ...directPresentation } = direct.message()!.presentation!;
    expect(streamedPresentation).toEqual(directPresentation);
    expect(streamed.step()?.targetPath).toBe("src/generated.ts");
    expect(streamed.step()?.targetPath).toBe(direct.step()?.targetPath);
    expect(streamed.step()?.title).toBe(direct.step()?.title);
  });

  it("keeps the live byte count moving between parses", () => {
    const { stream, step } = harness();
    stream(FULL_ARGS.slice(0, 9_000));
    const first = step()?.activity;
    expect(first).toMatch(/^Writing · \d+ KB$/);
    stream(FULL_ARGS.slice(0, 20_000));
    expect(step()?.activity).toMatch(/^Writing · \d+ KB$/);
    expect(step()?.activity).not.toBe(first);
  });

  it("leaves an unchanged call untouched without re-parsing it", () => {
    const { stream, step, message } = harness();
    stream(FULL_ARGS.slice(0, 9_000));
    const before = { step: step(), message: message(), parses: parseCalls.count };
    stream(FULL_ARGS.slice(0, 9_000));
    expect(step()).toBe(before.step);
    expect(message()).toBe(before.message);
    expect(parseCalls.count).toBe(before.parses);
  });

  it("re-parses small arguments on every change", () => {
    const { stream, step } = harness();
    stream('{"path":"src/a.ts"');
    expect(step()?.targetPath).toBe("src/a.ts");
    stream('{"path":"src/ab.ts"');
    expect(step()?.targetPath).toBe("src/ab.ts");
  });

  it("presents the final arguments when the complete call arrives after skipped parses", () => {
    const { stream, step, orchestrator } = harness();
    const late = JSON.stringify({ content: BODY, path: "src/late.ts" });
    stream(late.slice(0, 9_000));
    stream(late.slice(0, 12_000));
    expect(step()?.targetPath).toBeUndefined();
    orchestrator.emit({
      type: "tool_call",
      orchestratorId: "main",
      toolName: "workspace_create",
      toolCallId: "call-w",
      arguments: late
    });
    expect(step()?.targetPath).toBe("src/late.ts");
  });

  it("forgets streamed call signatures when a turn is discarded", () => {
    const { stream, bridge, orchestrator } = harness();
    stream('{"path":"src/a.ts"}');
    expect(bridge.streamedToolCallSignatures.size).toBe(1);
    orchestrator.emit({ type: "turn_discarded", orchestratorId: "main", reason: "retry" });
    expect(bridge.streamedToolCallSignatures.size).toBe(0);
    expect(bridge.streamedToolCallPreviews.size).toBe(0);
  });

  it("presents the synthetic final_answer call neither as a row nor as a committed preface", () => {
    const { bridge, orchestrator } = harness();
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      content: "Hello there.",
      toolCalls: [
        {
          id: "call-final",
          type: "function",
          function: { name: "final_answer", arguments: JSON.stringify({ answer: "Hello there." }) }
        }
      ]
    });
    const state = bridge.store.getState();
    expect(state.liveTurnPresentation?.steps.some((s) => s.toolCallId === "call-final")).not.toBe(
      true
    );
    expect(state.messages.some((m) => m.toolCallId === "call-final")).toBe(false);
    expect(
      state.messages.filter((m) => m.role === "assistant" && m.text === "Hello there.")
    ).toHaveLength(0);
  });
});
