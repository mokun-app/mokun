import { describe, expect, it } from "vitest";

import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";
import { runLoopRecovery } from "./loop-recovery.js";

const TOOLS: ProviderToolDefinition[] = [
  { type: "function", function: { name: "workspace_read", description: "read", parameters: {} } }
];

function makeGateway() {
  const requests: Array<Record<string, any>> = [];
  return {
    requests,
    async *streamChatCompletion(request: Record<string, any>) {
      requests.push(request);
      yield { choices: [{ index: 0, delta: { content: "Read the file first." } }] };
      yield { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };
    }
  };
}

const RECENT = [
  { role: "user" as const, content: "fix the bug" },
  { role: "assistant" as const, content: "trying again" }
];

const LIVE_PREFIX = [{ role: "system" as const, content: "LIVE SYSTEM PROMPT" }, ...RECENT];

describe("runLoopRecovery", () => {
  it("appends the analyst brief to the live conversation (the analyst is the live model)", async () => {
    const gateway = makeGateway();

    const diagnosis = await runLoopRecovery({
      stuckOn: "workspace_replace",
      activeRole: "main",
      recentHistory: RECENT,
      modelForRole: async (role) => ({ role, modelId: "one-model", source: "default" as const }),
      resolveEditFormat: async () => "whole",
      gateway: gateway as any,
      warmSurface: {
        modelId: "one-model",
        livePrefix: LIVE_PREFIX,
        tools: TOOLS,
        enableThinking: true
      }
    });

    expect(diagnosis).toBe("Read the file first.");
    const request = gateway.requests[0]!;
    expect(request.messages.slice(0, LIVE_PREFIX.length)).toEqual(LIVE_PREFIX);
    expect(request.messages).toHaveLength(LIVE_PREFIX.length + 1);
    expect(request.tools).toEqual(TOOLS);
    expect(request.tool_choice).toBe("none");
    // The brief that used to be a second system prompt at position 0 now rides
    // in the last message, where its size costs no cache.
    const last = String(request.messages.at(-1)?.content);
    expect(last).toContain("senior engineering lead");
    expect(last).toContain("workspace_replace");
  });

  it("keeps the slice-based side request when the recorded surface is another model", async () => {
    const gateway = makeGateway();

    await runLoopRecovery({
      stuckOn: "workspace_replace",
      activeRole: "main",
      recentHistory: RECENT,
      modelForRole: async (role) => ({
        role,
        modelId: "small-router",
        source: "default" as const
      }),
      resolveEditFormat: async () => "whole",
      gateway: gateway as any,
      warmSurface: {
        modelId: "big-coder",
        livePrefix: LIVE_PREFIX,
        tools: TOOLS,
        enableThinking: false
      }
    });

    const request = gateway.requests[0]!;
    expect(request.model).toBe("small-router");
    expect(String(request.messages[0]?.content)).toContain("senior engineering lead");
    expect(request.tools).toBeUndefined();
  });

  it("tracks session-frozen template kwargs on the warm path", async () => {
    const gateway = makeGateway();

    await runLoopRecovery({
      stuckOn: "workspace_replace",
      activeRole: "main",
      recentHistory: RECENT,
      modelForRole: async (role) => ({ role, modelId: "one-model", source: "default" as const }),
      resolveEditFormat: async () => "whole",
      gateway: gateway as any,
      warmSurface: {
        modelId: "one-model",
        livePrefix: LIVE_PREFIX,
        tools: TOOLS,
        enableThinking: true
      }
    });

    expect(gateway.requests[0]!.enable_thinking).toBe(true);
  });

  it("rejects an in-band tool call instead of quoting it back as a diagnosis", async () => {
    const gateway = {
      async *streamChatCompletion() {
        yield {
          choices: [{ index: 0, delta: { content: '<tool_call>{"name":"workspace_read"}' } }]
        };
        yield { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };
      }
    };

    const diagnosis = await runLoopRecovery({
      stuckOn: "workspace_replace",
      activeRole: "main",
      recentHistory: RECENT,
      modelForRole: async (role) => ({ role, modelId: "one-model", source: "default" as const }),
      resolveEditFormat: async () => "whole",
      gateway: gateway as any,
      warmSurface: {
        modelId: "one-model",
        livePrefix: LIVE_PREFIX,
        tools: TOOLS,
        enableThinking: true
      }
    });

    expect(diagnosis).toContain("Router provided no diagnosis");
  });

  it("still returns actionable guidance when the call fails", async () => {
    const diagnosis = await runLoopRecovery({
      stuckOn: "workspace_replace",
      activeRole: "main",
      recentHistory: RECENT,
      modelForRole: async (role) => ({ role, modelId: "one-model", source: "default" as const }),
      resolveEditFormat: async () => "whole",
      gateway: {
        streamChatCompletion: () => {
          throw new Error("boom");
        }
      } as any
    });

    expect(diagnosis).toContain("Do not retry workspace_replace");
  });

  it("points the analyst at the package copy when the history worked with a skill package", async () => {
    const skillHistory = [
      ...RECENT,
      {
        role: "assistant" as const,
        content: "",
        tool_calls: [
          {
            id: "call_1",
            type: "function" as const,
            function: { name: "read_skill_file", arguments: '{"path":"assets/page.html"}' }
          }
        ]
      }
    ];
    const run = async (recentHistory: typeof skillHistory) => {
      const gateway = makeGateway();
      await runLoopRecovery({
        stuckOn: "call_1",
        activeRole: "main",
        recentHistory,
        modelForRole: async (role) => ({ role, modelId: "one-model", source: "default" as const }),
        resolveEditFormat: async () => "whole",
        gateway: gateway as any
      });
      return JSON.stringify(gateway.requests[0]!.messages);
    };

    expect(await run(skillHistory)).toContain("`read_skill_file` with `path` and `to`");
    expect(await run(RECENT)).not.toContain("`read_skill_file` with `path` and `to`");
  });

  it("prescribes edit-or-done — not more reads — for no-mutate stalls", async () => {
    const diagnosis = await runLoopRecovery({
      stuckOn: "workspace_read, shell_exec",
      activeRole: "main",
      recentHistory: RECENT,
      modelForRole: async (role) => ({ role, modelId: "one-model", source: "default" as const }),
      resolveEditFormat: async () => "whole",
      gateway: {
        streamChatCompletion: () => {
          throw new Error("boom");
        }
      } as any
    });

    // A diagnosis is evidence, not a control: it used to return a fully
    // rendered `[RECOVERY MODE: no_mutate]` that the caller then glued into the
    // summary of a tool_cycle mode, so one message carried two markers and two
    // contradictory required actions.
    expect(diagnosis).toContain("without producing a workspace write");
    expect(diagnosis).not.toContain("[RECOVERY MODE:");
    expect(diagnosis).not.toMatch(/Try reading|Read the file first/i);
  });

  it("threads the run's abort signal into the diagnosis stream and stops reading on cancel", async () => {
    const controller = new AbortController();
    const seen: Array<AbortSignal | undefined> = [];
    const gateway = {
      async *streamChatCompletion(
        _request: Record<string, unknown>,
        _telemetry: unknown,
        signal?: AbortSignal
      ) {
        seen.push(signal);
        yield { choices: [{ index: 0, delta: { content: "partial " } }] };
        controller.abort();
        yield { choices: [{ index: 0, delta: { content: "never read" } }] };
      }
    };
    const diagnosis = await runLoopRecovery({
      stuckOn: "workspace_replace",
      activeRole: "main",
      recentHistory: RECENT,
      modelForRole: async (role) => ({ role, modelId: "one-model", source: "default" as const }),
      resolveEditFormat: async () => "whole",
      gateway: gateway as any,
      abortSignal: controller.signal
    });
    expect(seen).toEqual([controller.signal]);
    expect(diagnosis).not.toContain("never read");
  });
});
