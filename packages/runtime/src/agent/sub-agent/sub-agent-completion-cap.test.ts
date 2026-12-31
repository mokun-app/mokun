import { describe, expect, it } from "vitest";

import { resolveModelRuntimeProfile } from "../../models/model-runtime-profile.js";
import type { ChatCompletionChunk } from "../../provider/openai-compatible-gateway.js";
import { resolveDesiredTurnMaxTokens } from "../turn/provider-limits/provider-payload-policy.js";
import { createSubAgentSession, runSubAgentSession } from "./sub-agent-executor.js";
import type { SubAgentConfig } from "./types.js";

const MODEL = "claude-sonnet-5-6";

async function requestedCap(served?: number): Promise<number | undefined> {
  let asked: number | undefined;
  const config: SubAgentConfig = {
    parentId: "parent",
    goal: "List the files of src",
    contextFiles: [],
    agentType: "explore",
    parentTools: [],
    gateway: {
      async *streamChatCompletion(request: { max_tokens?: number }) {
        asked = request.max_tokens;
        yield {
          choices: [{ index: 0, delta: { content: "src holds a.ts." }, finish_reason: "stop" }]
        } as ChatCompletionChunk;
      }
    } as never,
    modelForRole: async () => ({ role: "subagent", modelId: MODEL, source: "default" }),
    ...(served !== undefined ? { getServedContextTokens: () => served } : {})
  };
  await runSubAgentSession(createSubAgentSession(config));
  return asked;
}

describe("the completion cap of a sub-agent turn", () => {
  it("is the one a main-loop turn on the same model asks for", async () => {
    const main = resolveDesiredTurnMaxTokens({
      modelProfile: resolveModelRuntimeProfile(MODEL),
      offersTools: false,
      thinking: true
    });
    expect(await requestedCap()).toBe(main);
  });

  it("stays inside the window the server loaded", async () => {
    const cap = await requestedCap(16_384);
    expect(cap).toBeGreaterThan(0);
    expect(cap).toBeLessThan(16_384);
  });
});
