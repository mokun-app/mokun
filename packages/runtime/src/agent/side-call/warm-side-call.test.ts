import { describe, expect, it } from "vitest";

import {
  buildWarmSideCall,
  looksLikeInBandToolCall,
  WARM_SIDE_CALL_THINKING_SURCHARGE_TOKENS,
  type WarmTurnSurface
} from "./warm-side-call.js";
import { runWarmSideCall } from "../warm-side-call-run.js";

const LIVE_PREFIX = [
  { role: "system" as const, content: "live system prompt" },
  { role: "user" as const, content: "build me a game" },
  { role: "assistant" as const, content: "on it" }
];

const TOOLS = [
  {
    type: "function" as const,
    function: { name: "workspace_read", description: "", parameters: {} }
  }
];

const surface = (overrides: Partial<WarmTurnSurface> = {}): WarmTurnSurface => ({
  modelId: "qwen",
  livePrefix: LIVE_PREFIX,
  tools: TOOLS,
  enableThinking: true,
  ...overrides
});

const isolated = {
  modelId: "qwen",
  messages: [
    { role: "system" as const, content: "utility system prompt" },
    { role: "user" as const, content: "payload" }
  ],
  enableThinking: false
};

describe("buildWarmSideCall", () => {
  it("appends the brief after the live prefix and re-serves the tool block", () => {
    const { request, warm } = buildWarmSideCall({
      brief: "instruction\n\npayload",
      replyTokens: 900,
      surface: surface(),
      isolated
    });

    expect(warm).toBe(true);
    // Prefix byte-identical, brief last.
    expect(request.messages.slice(0, LIVE_PREFIX.length)).toEqual(LIVE_PREFIX);
    expect(request.messages.at(-1)).toEqual({ role: "user", content: "instruction\n\npayload" });
    expect(request.tools).toBe(TOOLS);
    expect(request.tool_choice).toBe("none");
    // Template kwargs must match the live turn, not the caller's preference.
    expect(request.enable_thinking).toBe(true);
    expect(request.max_tokens).toBe(900 + WARM_SIDE_CALL_THINKING_SURCHARGE_TOKENS);
  });

  it("samples a thinking reply like the live turn, and decodes greedily only without thinking", () => {
    const sampling = { temperature: 1, top_p: 1, top_k: 0, min_p: 0 };
    const live = buildWarmSideCall({ brief: "b", surface: surface({ sampling }), isolated });
    expect(live.request).toMatchObject(sampling);
    // No live row: the server's default, never temperature 0 on a thinking reply.
    const silent = buildWarmSideCall({ brief: "b", surface: surface(), isolated });
    expect(silent.request.temperature).toBeUndefined();
    const plain = buildWarmSideCall({
      brief: "b",
      surface: surface({ enableThinking: false }),
      isolated
    });
    expect(plain.request.temperature).toBe(0);
    expect(buildWarmSideCall({ brief: "b", isolated }).request.temperature).toBe(0);
    const coldThinking = buildWarmSideCall({
      brief: "b",
      isolated: { ...isolated, enableThinking: true }
    });
    expect(coldThinking.request.temperature).toBeUndefined();
  });

  it("re-serves the session reasoning_effort so the side call renders the live template head", () => {
    const warm = buildWarmSideCall({
      brief: "b",
      surface: surface({ reasoningEffort: "none" }),
      isolated
    });
    expect(warm.request.reasoning_effort).toBe("none");
    const cold = buildWarmSideCall({ brief: "b", surface: surface(), isolated });
    expect(cold.request.reasoning_effort).toBeUndefined();
  });

  it("routes a hosted side call under its own key so it never moves the chat's session", () => {
    const withKey = buildWarmSideCall({
      brief: "b",
      surface: surface({ promptCacheKey: "mokun-session" }),
      isolated
    });
    expect(withKey.request.prompt_cache_key).toBe("mokun-session:side");
    expect(withKey.request.prompt_cache_key).not.toBe("mokun-session");
    expect(
      buildWarmSideCall({ brief: "b", surface: surface(), isolated }).request
    ).not.toHaveProperty("prompt_cache_key");
  });

  it("re-serves the live tool block on every warm side call — no opt-out", () => {
    // Qwen templates render the tool block ahead of the system prompt: a warm
    // call without it diverges after ~3 tokens even though the messages match.
    const { request, warm } = buildWarmSideCall({
      brief: "plan\n\npayload",
      replyTokens: 400,
      surface: surface(),
      isolated
    });

    expect(warm).toBe(true);
    expect(request.tools).toBe(TOOLS);
    expect(request.tool_choice).toBe("none");
  });

  it("skips the thinking surcharge when the live turn had thinking off", () => {
    const { request } = buildWarmSideCall({
      brief: "brief",
      replyTokens: 1_200,
      surface: surface({ enableThinking: false }),
      isolated
    });

    expect(request.enable_thinking).toBe(false);
    expect(request.max_tokens).toBe(1_200);
  });

  it("omits tools when the live turn sent none (structured tool mode)", () => {
    const { request, warm } = buildWarmSideCall({
      brief: "brief",
      replyTokens: 400,
      surface: surface({ tools: undefined }),
      isolated
    });

    expect(warm).toBe(true);
    expect(request.tools).toBeUndefined();
    expect(request.tool_choice).toBeUndefined();
  });

  it("falls back to the isolated form when no surface is available", () => {
    const { request, warm } = buildWarmSideCall({
      brief: "brief",
      replyTokens: 400,
      isolated
    });

    expect(warm).toBe(false);
    expect(request.messages).toEqual(isolated.messages);
    expect(request.model).toBe("qwen");
    expect(request.enable_thinking).toBe(false);
    expect(request.max_tokens).toBe(400);
    expect(request.tools).toBeUndefined();
  });

  it("falls back when the side call runs on a different model than the live turn", () => {
    const { request, warm } = buildWarmSideCall({
      brief: "brief",
      replyTokens: 400,
      surface: surface({ modelId: "other-model" }),
      isolated
    });

    expect(warm).toBe(false);
    expect(request.messages).toEqual(isolated.messages);
  });

  it("thinks as the session does in the isolated form, and keeps a utility call's thinking off", () => {
    const live = surface({ modelId: "other-model", enableThinking: true, reasoningEffort: "low" });
    const thinking = buildWarmSideCall({
      brief: "brief",
      surface: live,
      isolated: { ...isolated, enableThinking: true }
    }).request;
    expect([thinking.enable_thinking, thinking.reasoning_effort]).toEqual([true, "low"]);

    const sessionOff = buildWarmSideCall({
      brief: "brief",
      surface: surface({ modelId: "other-model", enableThinking: false, reasoningEffort: "none" }),
      isolated: { ...isolated, enableThinking: true }
    }).request;
    expect([sessionOff.enable_thinking, sessionOff.reasoning_effort]).toEqual([false, "none"]);

    const utility = buildWarmSideCall({ brief: "brief", surface: live, isolated }).request;
    expect([utility.enable_thinking, utility.reasoning_effort]).toEqual([false, undefined]);
  });
});

describe("warm-side-call architectural guard", () => {
  // Every non-user-facing gateway call that runs outside the orchestrator loop
  // must go through buildWarmSideCall. Callers that bypass it get an isolated
  // prompt family which LRU-evicts the live slot on n_slots=1 (KV-cache audit
  // B1, measured 19k hidden request). Intentional exceptions document the reason
  // in their header comment referencing Harness-Intentional-Exceptions.md §9.
  //
  // This test greps the source for direct createChatCompletion calls outside of:
  //   1. The gateway/provider layer itself
  //   2. Files that document an intentional exception (§9)
  //   3. Test files
  //   4. The orchestrator main loop (stream-turn-provider, sub-agent-executor)
  //
  // If this test breaks, the new call site should either use buildWarmSideCall
  // or add an intentional exception annotation with a documented reason.
  it("no new createChatCompletion calls bypass buildWarmSideCall without an exception annotation", async () => {
    const { execSync } = await import("node:child_process");
    const runtimeSrc = new URL("../..", import.meta.url).pathname;
    // Find all .ts files (not tests) that call createChatCompletion
    const grepResult = execSync(
      `grep -rl "createChatCompletion" "${runtimeSrc}" --include="*.ts" | grep -v ".test.ts" | grep -v "node_modules" || true`,
      { encoding: "utf-8" }
    ).trim();
    if (!grepResult) return;
    const files = grepResult.split("\n").filter(Boolean);

    // Allowlist: files that legitimately call createChatCompletion directly
    const allowedPatterns = [
      /provider\//, // gateway layer
      /orchestrator\/phases\/stream-turn-provider\.ts$/, // main loop
      /sub-agent.*executor\.ts$/, // sub-agent main loop
      /replay\//, // transcript replay
      /loop-scenarios\// // test fixtures
    ];
    // Intentional exceptions are allowed IF they annotate §9
    const exceptionsAnnotation = /Harness-Intentional-Exceptions\.md.*§9|Intentional-Exception/;

    const violations: string[] = [];
    for (const file of files) {
      if (allowedPatterns.some((p) => p.test(file))) continue;
      const content = execSync(`cat "${file}"`, { encoding: "utf-8" });
      // Declarations / type annotations don't count
      const hasCallSite = /\.createChatCompletion\s*\(/.test(content);
      if (!hasCallSite) continue;
      if (exceptionsAnnotation.test(content)) continue;
      // Must import buildWarmSideCall
      if (/buildWarmSideCall/.test(content)) continue;
      violations.push(file.replace(runtimeSrc, ""));
    }
    expect(
      violations,
      `These files call createChatCompletion without using buildWarmSideCall or documenting an intentional exception (§9):\n${violations.join("\n")}`
    ).toEqual([]);
  });
});

describe("looksLikeInBandToolCall", () => {
  it("detects the shapes small models emit as plain text", () => {
    expect(looksLikeInBandToolCall('<tool_call>{"name":"x"}</tool_call>')).toBe(true);
    expect(looksLikeInBandToolCall("<function=workspace_read>")).toBe(true);
    expect(looksLikeInBandToolCall("<|tool_call_begin|>")).toBe(true);
  });

  it("detects DeepSeek DSML in-band tool markup", () => {
    expect(looksLikeInBandToolCall('<｜DSML｜tool_calls>\n<｜DSML｜invoke name="web_fetch">')).toBe(
      true
    );
    expect(looksLikeInBandToolCall("<|DSML|>tool_calls")).toBe(true);
  });

  it("passes ordinary prose", () => {
    expect(looksLikeInBandToolCall("## Goal\nShip the game loop.")).toBe(false);
  });
});

describe("runWarmSideCall", () => {
  const gatewayOf = (chunks: unknown[], failWith?: Error) => ({
    requests: [] as unknown[],
    async *streamChatCompletion(request: unknown) {
      this.requests.push(request);
      yield* chunks as never[];
      if (failWith) throw failWith;
    }
  });
  const text = (content: string, finish: "stop" | "length" = "stop") => [
    { choices: [{ index: 0, delta: { content }, finish_reason: null }] },
    { choices: [{ index: 0, delta: {}, finish_reason: finish }] }
  ];
  const input = { brief: "b", replyTokens: 100, surface: surface() };

  it("sends the warm form only and returns the reply text", async () => {
    const gateway = gatewayOf(text(" answer "));
    expect(await runWarmSideCall(gateway as never, input)).toEqual({ ok: true, text: "answer" });
    expect(gateway.requests[0]).toMatchObject({ tool_choice: "none" });
    // No live surface: nothing is sent, there is no cold form for this caller.
    const cold = gatewayOf(text("x"));
    expect(await runWarmSideCall(cold as never, { ...input, surface: undefined })).toEqual({
      ok: false,
      reason: "cold"
    });
    expect(cold.requests).toEqual([]);
  });

  it("stops reading a reply that loops, in the answer or in the reasoning", async () => {
    for (const channel of ["content", "reasoning_content"] as const) {
      let pulled = 0;
      const looping = {
        async *streamChatCompletion() {
          for (let i = 0; i < 5_000; i++) {
            pulled += 1;
            yield {
              choices: [
                {
                  index: 0,
                  delta: { [channel]: "Ich starte jetzt die Suche nach den Reihen.\n\n" },
                  finish_reason: null
                }
              ]
            };
          }
        }
      };
      expect(await runWarmSideCall(looping as never, input)).toMatchObject({ ok: false });
      expect(pulled, channel).toBeLessThan(500);
    }
  });

  it("stops an answer that outgrows its allowance, whatever it says", async () => {
    let pulled = 0;
    const endless = {
      async *streamChatCompletion() {
        for (let i = 0; i < 20_000; i++) {
          pulled += 1;
          yield {
            choices: [{ index: 0, delta: { content: ` step ${i}.` }, finish_reason: null }]
          };
        }
      }
    };
    expect(await runWarmSideCall(endless as never, input)).toEqual({
      ok: false,
      reason: "truncated"
    });
    expect(pulled).toBeGreaterThan(input.replyTokens);
    expect(pulled).toBeLessThan(2_048);
  });

  it("does not take a cut, empty, in-band or failed reply for an answer", async () => {
    expect(await runWarmSideCall(gatewayOf(text("{", "length")) as never, input)).toMatchObject({
      ok: false,
      reason: "truncated"
    });
    expect(await runWarmSideCall(gatewayOf(text("  ")) as never, input)).toMatchObject({
      ok: false,
      reason: "empty"
    });
    expect(
      await runWarmSideCall(gatewayOf(text('<tool_call>{"name":"x"}</tool_call>')) as never, input)
    ).toMatchObject({ ok: false, reason: "tool_call" });
    expect(await runWarmSideCall(gatewayOf([], new Error("down")) as never, input)).toEqual({
      ok: false,
      reason: "error",
      detail: "down"
    });
  });
});
