import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { rmSync } from "node:fs";

import { makeTempDirSync } from "@mokun/core/test-support";
import {
  ProviderNetworkError,
  type ChatCompletionChunk
} from "../../../provider/openai-compatible-gateway.js";
import { makeProviderHttpError } from "../../../provider/openai-error-mapping.js";
import type { ProviderGateway } from "../../../provider/provider-types.js";
import { AgentOrchestrator } from "../../orchestrator.js";
import type { AnyAgentEvent } from "../../events.js";

/** Retry waits taken, in order; a held wait lasts until the run is cancelled. */
const waits = vi.hoisted(() => Object.assign([] as number[], { hold: false }));

vi.mock("../../../provider/abort-delay.js", () => ({
  delayMs: (ms: number, signal?: AbortSignal): Promise<void> => {
    waits.push(ms);
    if (!waits.hold) return Promise.resolve();
    return new Promise<void>((_resolve, reject) => {
      signal?.addEventListener(
        "abort",
        () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
        { once: true }
      );
    });
  }
}));

const WORKSPACE_ROOT = makeTempDirSync("mokun-transport-recovery-");
beforeEach(() => {
  waits.length = 0;
  waits.hold = false;
});
afterAll(() => rmSync(WORKSPACE_ROOT, { recursive: true, force: true }));

type Step = "drop" | "limit" | "limit-for-a-day" | "read" | "answer";

/** What the scripted gateway saw: model calls made and the request bodies it was sent. */
interface Calls {
  count: number;
  requests: string[];
}

function chunk(delta: Record<string, unknown>, finish: string | null): ChatCompletionChunk {
  return { choices: [{ index: 0, delta, finish_reason: finish }] } as ChatCompletionChunk;
}

/** Plays one scripted step per model call; the loopback budget allows 2 recoveries. */
function scriptedGateway(steps: Step[], calls?: Calls) {
  let call = 0;
  return {
    async *streamChatCompletion(request: unknown) {
      const step = steps[call] ?? "answer";
      call += 1;
      if (calls) {
        calls.count = call;
        calls.requests.push(JSON.stringify(request));
      }
      if (step === "limit-for-a-day") {
        throw makeProviderHttpError(
          429,
          '{"error":{"message":"Daily token limit is exceeded.","code":"429"}}',
          undefined,
          new Headers({ "retry-after": "86400" })
        );
      }
      if (step === "limit") {
        throw makeProviderHttpError(
          429,
          '{"error":{"message":"Token rate limit is exceeded. Try again in 3 seconds.","code":"429"}}',
          undefined,
          new Headers({ "retry-after-ms": "3000" })
        );
      }
      if (step === "drop") {
        yield chunk({ content: "partial" }, null);
        throw new ProviderNetworkError("Stream connection lost — terminated");
      }
      if (step === "read") {
        yield chunk(
          {
            tool_calls: [
              {
                index: 0,
                id: `read-${call}`,
                function: {
                  name: "workspace_read",
                  arguments: JSON.stringify({ path: `f${call}.ts` })
                }
              }
            ]
          },
          null
        );
        yield chunk({}, "stop");
        return;
      }
      yield chunk({ content: "The scripted run finished and reported its result." }, null);
      yield chunk({}, "stop");
    }
  };
}

function orchestratorFor(steps: Step[], calls?: Calls): AgentOrchestrator {
  const readTool = {
    name: "workspace_read",
    description: "read a file",
    execute: async () => "file contents"
  };
  return new AgentOrchestrator({
    workspaceRoot: WORKSPACE_ROOT,
    finalQaGateMode: "off",
    gateway: scriptedGateway(steps, calls) as unknown as ProviderGateway,
    systemPrompt: "system",
    tools: [readTool],
    subAgentTools: [readTool],
    maxTurns: 12,
    modelForRole: async (role) => ({ role, modelId: "main-model", source: "default" }),
    responseMode: "code",
    enable_thinking: false
  });
}

describe("mid-stream transport recovery", () => {
  it("fails with the connection error once the budget is spent", async () => {
    const orchestrator = orchestratorFor(["drop", "drop", "drop", "answer"]);

    await expect(orchestrator.execute("read the config", undefined, "main")).rejects.toThrow(
      /connection lost/i
    );
  }, 30_000);

  it("refunds the budget when a turn gets through between disconnects", async () => {
    const orchestrator = orchestratorFor(["drop", "read", "drop", "read", "drop", "answer"]);

    const result = await orchestrator.execute("read the config", undefined, "main");

    expect(result).toContain("scripted run finished");
    expect(orchestrator.status).toBe("closed");
  }, 30_000);
});

const RESUME_STEER = "RECOVERY MODE: provider_retry";

describe("rate-limit recovery", () => {
  it("waits the server's Retry-After, then completes the same turn", async () => {
    const calls: Calls = { count: 0, requests: [] };
    const orchestrator = orchestratorFor(["limit", "limit", "answer"], calls);
    const events: AnyAgentEvent[] = [];
    orchestrator.on((event) => events.push(event));

    const result = await orchestrator.execute("read the config", undefined, "main");

    expect(result).toContain("scripted run finished");
    expect(calls.count).toBe(3);
    expect(waits.filter((ms) => ms === 3_000)).toHaveLength(2);
    expect(events.some((event) => event.type === "status" && event.status === "error")).toBe(false);
  }, 30_000);

  it("steers the model after a dropped stream but not after a rate limit", async () => {
    const dropped: Calls = { count: 0, requests: [] };
    await orchestratorFor(["drop", "answer"], dropped).execute(
      "read the config",
      undefined,
      "main"
    );
    expect(dropped.requests[1]).toContain(RESUME_STEER);

    const limited: Calls = { count: 0, requests: [] };
    await orchestratorFor(["limit", "answer"], limited).execute(
      "read the config",
      undefined,
      "main"
    );
    expect(limited.count).toBe(2);
    expect(limited.requests[1]).not.toContain(RESUME_STEER);
  }, 30_000);

  it("fails at once, without waiting, when the provider asks for more than the cap", async () => {
    const calls: Calls = { count: 0, requests: [] };
    const orchestrator = orchestratorFor(["limit-for-a-day", "answer"], calls);

    await expect(orchestrator.execute("read the config", undefined, "main")).rejects.toThrow(/429/);

    expect(calls.count).toBe(1);
    expect(waits).toHaveLength(0);
  }, 30_000);

  it("fails with the rate-limit error once the recovery budget is spent", async () => {
    const orchestrator = orchestratorFor(["limit", "limit", "limit", "answer"]);

    await expect(orchestrator.execute("read the config", undefined, "main")).rejects.toThrow(/429/);
  }, 30_000);

  it("stops waiting when the user cancels", async () => {
    waits.hold = true;
    const calls: Calls = { count: 0, requests: [] };
    const orchestrator = orchestratorFor(["limit", "answer"], calls);

    const run = orchestrator.execute("read the config", undefined, "main");
    await vi.waitFor(() => expect(waits).toContain(3_000));
    orchestrator.cancel();
    await run;

    expect(calls.count).toBe(1);
  }, 30_000);
});
