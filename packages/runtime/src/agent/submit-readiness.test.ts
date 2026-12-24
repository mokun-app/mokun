import { afterEach, describe, expect, it, vi } from "vitest";

import { AgentController } from "./controller/agent-controller.js";
import { AgentStore } from "./store/agent-store.js";
import { awaitSubmitReadiness, type SubmitReadinessGate } from "./submit-readiness.js";
import type { ChatCompletionChunk } from "../provider/openai-compatible-gateway.js";
import { makeTempDirSync } from "@mokun/core/test-support";

afterEach(() => {
  vi.useRealTimers();
});

describe("awaitSubmitReadiness", () => {
  it("returns at once when every gate is ready", async () => {
    const report = await awaitSubmitReadiness([{ name: "mcp", wait: async () => undefined }]);
    expect(report).toEqual({ pending: [], failed: [] });
  });

  it("bounds the wait: a gate still pending at the budget is reported, not awaited", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const gates: SubmitReadinessGate[] = [
      { name: "mcp", wait: () => new Promise<void>(() => undefined) },
      { name: "workspace-boundary", wait: async () => undefined }
    ];
    const settled = vi.fn();
    const waiting = awaitSubmitReadiness(gates, 1_000).then(settled);
    await vi.advanceTimersByTimeAsync(999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await waiting;
    expect(settled).toHaveBeenCalledWith({ pending: ["mcp"], failed: [] });
    warn.mockRestore();
  });

  it("lets a gate that waits for a person keep its own, longer wait", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let arrive: () => void = () => undefined;
    const gates: SubmitReadinessGate[] = [
      {
        name: "provider-keys",
        wait: () => new Promise<void>((resolve) => (arrive = resolve)),
        budgetMs: 5_000
      }
    ];
    const settled = vi.fn();
    const waiting = awaitSubmitReadiness(gates, 1_000).then(settled);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(settled).not.toHaveBeenCalled();
    arrive();
    await waiting;
    expect(settled).toHaveBeenCalledWith({ pending: [], failed: [] });
    warn.mockRestore();
  });

  it("fails open: a gate that rejects is reported and the submit proceeds", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const report = await awaitSubmitReadiness([
      { name: "mcp", wait: () => Promise.reject(new Error("spawn failed")) }
    ]);
    expect(report).toEqual({ pending: [], failed: ["mcp"] });
    warn.mockRestore();
  });
});

const chunk = (content: string): ChatCompletionChunk => ({
  choices: [{ index: 0, delta: { content }, finish_reason: null }]
});
const finish = (): ChatCompletionChunk => ({
  choices: [{ index: 0, delta: {}, finish_reason: "stop" }]
});

function controllerWithReadinessGate() {
  let ready!: () => void;
  const gate = new Promise<void>((resolve) => (ready = resolve));
  const modelCalls: number[] = [];
  const store = new AgentStore({ activeModel: "test", providerHealth: "healthy" });
  const controller = new AgentController(store, {
    gateway: {
      async *streamChatCompletion() {
        modelCalls.push(Date.now());
        yield chunk("Done.");
        yield finish();
      }
    } as never,
    selectionStore: {
      getModelForRole: async (role: string) => ({ role, modelId: "test", source: "default" })
    } as never,
    workspaceRoot: makeTempDirSync("mokun-submit-readiness-"),
    getWorkspaceSummary: () => "[MOKUN_CHAT_MODE]\nchat project",
    docsyncManager: {} as never,
    executeBuiltinTool: async () => "",
    submitReadiness: [{ name: "mcp", wait: () => gate }]
  });
  return { store, controller, modelCalls, ready };
}

async function until(predicate: () => boolean, label: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`timed out waiting for ${label}`);
}

describe("submit readiness inside the run", () => {
  it("admits first: the user row and working phase appear while MCP still starts", async () => {
    const { store, controller, modelCalls, ready } = controllerWithReadinessGate();
    const run = controller.sendComposer("hello");
    await until(
      () => store.getState().messages.some((m) => m.role === "user" && m.text === "hello"),
      "user row"
    );
    expect(store.getState().generating).toBe(true);
    expect(store.getState().generationPhase).toBe("working");
    expect(modelCalls).toHaveLength(0);

    ready();
    await run;
    expect(modelCalls).toHaveLength(1);
  });

  it("a Stop while waiting ends the submit before any model call", async () => {
    const { store, controller, modelCalls, ready } = controllerWithReadinessGate();
    const run = controller.sendComposer("hello");
    await until(() => store.getState().generating, "admission");
    controller.cancel();
    ready();
    await run;
    expect(modelCalls).toHaveLength(0);
    expect(store.getState().generating).toBe(false);
    expect(store.getState().generationPhase).toBe("stopped");
  });
});
