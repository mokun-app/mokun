import { describe, expect, it, vi } from "vitest";

import {
  createResearchPlanner,
  createWebContentDigester,
  describePlannerFailure,
  looksLikeContaminatedWebDigest,
  WEB_DIGEST_NOT_RELEVANT
} from "./web-digest.js";
import type { WarmTurnSurface } from "../../../agent/side-call/warm-side-call.js";
import { DEFAULT_MAX_CONTEXT_TOKENS } from "@mokun/core";
import { runWithToolContextBudget } from "../../../utils/tool-call-context.js";

const LIVE_PREFIX = [
  { role: "system" as const, content: "LIVE SYSTEM PROMPT" },
  { role: "user" as const, content: "research the pricing page" }
];

const TOOLS = [
  { type: "function" as const, function: { name: "web_fetch", description: "", parameters: {} } }
];

const surface: WarmTurnSurface = {
  modelId: "qwen",
  livePrefix: LIVE_PREFIX,
  tools: TOOLS,
  enableThinking: true
};

function makeGateway(reply: string) {
  const requests: Array<Record<string, any>> = [];
  return {
    requests,
    streamChatCompletion(request: Record<string, any>) {
      requests.push(request);
      return (async function* () {
        yield { choices: [{ index: 0, delta: { content: reply } }] };
        yield { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };
      })();
    }
  };
}

/** A page the stand-in digest "- price: $20/mo" is actually extracted from. */
const PRICING_PAGE = "Pricing. The Pro plan price is $20/mo, billed monthly. Cancel anytime.";

describe("web digest (KV-cache audit 1-02)", () => {
  it("appends to the live conversation instead of opening a second prompt family", async () => {
    const gateway = makeGateway("- price: $20/mo");
    const digest = createWebContentDigester({
      gateway: gateway as any,
      getModelId: () => "qwen",
      getWarmSurface: async () => surface
    });

    const result = await digest(PRICING_PAGE, "find the price", "https://example.com/pricing");

    expect(result).toBe("- price: $20/mo");
    const request = gateway.requests[0]!;
    expect(request.messages.slice(0, LIVE_PREFIX.length)).toEqual(LIVE_PREFIX);
    expect(request.messages).toHaveLength(LIVE_PREFIX.length + 1);
    // Instruction and page both ride in the last message, where size is free.
    const last = String(request.messages.at(-1)?.content);
    expect(last).toContain("You extract the parts of a web page");
    expect(last).toContain("--- PAGE CONTENT START ---");
    // Tool block re-served verbatim, kwargs match the live turn (one variant).
    expect(request.tools).toEqual(TOOLS);
    expect(request.tool_choice).toBe("none");
    expect(request.enable_thinking).toBe(true);
  });

  it("keeps session-frozen kwargs on the isolated form when no turn is live", async () => {
    const gateway = makeGateway("- price: $20/mo");
    const digest = createWebContentDigester({
      gateway: gateway as any,
      getModelId: () => "qwen"
    });

    await digest(PRICING_PAGE, "find the price", "https://example.com/pricing");

    const request = gateway.requests[0]!;
    expect(request.messages).toHaveLength(2);
    expect(String(request.messages[0]?.content)).toContain("You extract the parts of a web page");
    expect(request.enable_thinking).toBe(true);
    expect(request.tools).toBeUndefined();
  });

  it("survives a warm-surface lookup that throws", async () => {
    const gateway = makeGateway("- price: $20/mo");
    const digest = createWebContentDigester({
      gateway: gateway as any,
      getModelId: () => "qwen",
      getWarmSurface: async () => {
        throw new Error("no orchestrator");
      }
    });

    expect(await digest(PRICING_PAGE, "find the price", "https://example.com/x")).toBe(
      "- price: $20/mo"
    );
    expect(gateway.requests[0]!.messages).toHaveLength(2);
  });

  it("falls back to raw content when the model answers with a tool call", async () => {
    // The warm form re-serves the tool block; `tool_choice: "none"` only blocks
    // the native path. A blob like this as "digest" would erase the page.
    const gateway = makeGateway('<tool_call>{"name":"web_fetch"}</tool_call>');
    const digest = createWebContentDigester({
      gateway: gateway as any,
      getModelId: () => "qwen",
      getWarmSurface: async () => surface
    });

    expect(await digest("page", "goal", "https://example.com")).toBeNull();
  });

  it("reports NOT_RELEVANT as its own verdict, distinct from a failed digest", async () => {
    const gateway = makeGateway("NOT_RELEVANT");
    const digest = createWebContentDigester({
      gateway: gateway as any,
      getModelId: () => "qwen"
    });

    expect(await digest("page", "goal", "https://example.com")).toBe(WEB_DIGEST_NOT_RELEVANT);
  });

  it("rejects digests whose words are not the page's, in any language", () => {
    const page =
      "Billing. Workspace admins can set monthly spend limits per project. Limits reset on the first day of the month.";
    for (const chat of [
      "Danke für den Hinweis. Du hast recht — ich habe die Doku jetzt geprüft.",
      "Merci pour la remarque, tu as raison — je vais vérifier la documentation.",
      "ご指摘ありがとうございます。ドキュメントを確認します。"
    ]) {
      expect(looksLikeContaminatedWebDigest(chat, page), chat).toBe(true);
    }
    expect(
      looksLikeContaminatedWebDigest("- Workspace admins can set monthly spend limits.", page)
    ).toBe(false);
  });
});

describe("research planner (KV-cache audit 1-02)", () => {
  it("appends to the live conversation and rejects tool-call replies", async () => {
    const warmGateway = makeGateway("1. search pricing\n2. compare tiers");
    const planner = createResearchPlanner({
      gateway: warmGateway as any,
      getModelId: () => "qwen",
      getWarmSurface: async () => surface
    });

    expect(await planner("You plan research.", "goal: pricing")).toContain("search pricing");
    expect(warmGateway.requests[0]!.messages.slice(0, LIVE_PREFIX.length)).toEqual(LIVE_PREFIX);
    // The tool block is part of the rendered prefix; dropping it re-prefills everything.
    expect(warmGateway.requests[0]!.tools).toEqual(TOOLS);
    expect(warmGateway.requests[0]!.tool_choice).toBe("none");
    expect(String(warmGateway.requests[0]!.messages.at(-1)?.content)).toContain(
      "Do not call any tool"
    );

    const toolCallGateway = makeGateway("<tool_call>{}</tool_call>");
    const rejecting = createResearchPlanner({
      gateway: toolCallGateway as any,
      getModelId: () => "qwen",
      getWarmSurface: async () => surface
    });

    expect(await rejecting("You plan research.", "goal: pricing")).toBeNull();
  });
});

describe("research planner reply grammar", () => {
  const schema = { name: "research_queries", schema: { type: "array", items: { type: "string" } } };

  async function formatSent(options: {
    servingClass?: "local_fragile" | "local_capable" | "hosted";
    replySchema?: typeof schema;
  }): Promise<unknown> {
    const gateway = makeGateway('["a b"]');
    const planner = createResearchPlanner({
      gateway: gateway as any,
      getModelId: () => "qwen",
      getWarmSurface: async () => surface,
      ...(options.servingClass ? { getServingClass: () => options.servingClass! } : {})
    });
    await planner("You plan research.", "goal: pricing", {
      ...(options.replySchema ? { replySchema: options.replySchema } : {})
    });
    return gateway.requests[0]!.response_format;
  }

  it("decodes a schema'd reply under a grammar on a self-hosted endpoint, warm prefix intact", async () => {
    const expected = { type: "json_schema", json_schema: schema };
    expect(await formatSent({ servingClass: "local_fragile", replySchema: schema })).toEqual(
      expected
    );
    expect(await formatSent({ servingClass: "local_capable", replySchema: schema })).toEqual(
      expected
    );
  });

  it("sends no grammar to a hosted endpoint or for a call without a schema", async () => {
    expect(await formatSent({ servingClass: "hosted", replySchema: schema })).toBeUndefined();
    expect(await formatSent({ servingClass: "local_fragile" })).toBeUndefined();
  });
});

async function sentPayloadDefault(user: string): Promise<string> {
  const gateway = makeGateway("1. search");
  const planner = createResearchPlanner({
    gateway: gateway as any,
    getModelId: () => "qwen",
    getWarmSurface: async () => surface
  });
  await planner("You plan research.", user);
  return String(gateway.requests[0]!.messages.at(-1)?.content);
}

describe("research planner input budget", () => {
  async function sentPayload(user: string, maxInputChars: number): Promise<string> {
    const gateway = makeGateway("1. search");
    const planner = createResearchPlanner({
      gateway: gateway as any,
      getModelId: () => "qwen",
      getWarmSurface: async () => surface
    });
    await planner("You plan research.", user, { maxInputChars });
    return String(gateway.requests[0]!.messages.at(-1)?.content);
  }

  it("cuts a Japanese brief by token cost and keeps the Latin cut unchanged", async () => {
    const japanese = await sentPayload("調査の目的".repeat(100) + "ZQEND", 300);
    expect(japanese).toContain("調査の目的");
    expect(japanese).not.toContain("ZQEND");
    // 300 equivalents / 3 per glyph = at most 100 glyphs, not 300.
    expect(japanese.split("調査の目的").length - 1).toBeLessThanOrEqual(20);

    const latin = await sentPayload(`${"a".repeat(299)}BZQEND`, 300);
    expect(latin).toContain(`${"a".repeat(299)}B`);
    expect(latin).not.toContain("ZQEND");
  });

  it("defaults the cap to 12k at the default window and scales it with the live one", async () => {
    const sentLength = async (tokens: number | undefined): Promise<number> => {
      const send = () => sentPayloadDefault("q".repeat(40_000));
      const payload = await (tokens === undefined
        ? send()
        : runWithToolContextBudget(tokens, send));
      return payload.split("q").length - 1;
    };
    expect(await sentLength(undefined)).toBe(12_000);
    expect(await sentLength(DEFAULT_MAX_CONTEXT_TOKENS)).toBe(12_000);
    expect(await sentLength(DEFAULT_MAX_CONTEXT_TOKENS * 2)).toBe(24_000);
    expect(await sentLength(DEFAULT_MAX_CONTEXT_TOKENS / 2)).toBe(6_000);
  });

  it("never cuts through a ZWJ emoji sequence", async () => {
    const family = "👨\u200D👩\u200D👧\u200D👦";
    const payload = await sentPayload(`MARK${family.repeat(100)}`, 30);
    const kept = payload.slice(payload.indexOf("MARK") + 4);
    expect(kept.length).toBeGreaterThan(0);
    expect(kept).toBe(family.repeat(kept.length / family.length));
  });
});

describe("research planner diagnostics", () => {
  function streamGateway(chunks: Array<Record<string, unknown>>, fail?: Error) {
    return {
      streamChatCompletion() {
        return (async function* () {
          if (fail) throw fail;
          for (const delta of chunks) yield { choices: [{ index: 0, ...delta }] };
        })();
      }
    };
  }

  it("names a reply budget eaten by reasoning, a cut-off reply and a failed call", async () => {
    const seen: string[] = [];
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const run = async (gateway: unknown) =>
      createResearchPlanner({ gateway: gateway as any, getModelId: () => "qwen" })(
        "You cross-check.",
        "brief",
        { onDiagnostics: (diagnostics) => seen.push(diagnostics.outcome) }
      );

    expect(
      await run(
        streamGateway([
          { delta: { reasoning_content: "thinking ".repeat(50) } },
          { delta: {}, finish_reason: "length" }
        ])
      )
    ).toBeNull();
    expect(
      await run(
        streamGateway([
          { delta: { content: '{"claims":[{"claim":"a"' } },
          { delta: {}, finish_reason: "length" }
        ])
      )
    ).toContain("claims");
    expect(await run(streamGateway([], new Error("socket hang up")))).toBeNull();

    expect(seen).toEqual(["reasoning_exhausted", "truncated", "error"]);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("[research-planner] reasoning_exhausted")
    );
    expect(
      describePlannerFailure({ outcome: "reasoning_exhausted", replyChars: 0, reasoningChars: 400 })
    ).toBe("the model spent its reply budget on reasoning");
    warn.mockRestore();
  });
});

describe("web digest width on the serving lane", () => {
  /** A gateway that holds each reply open for a tick and counts how many are open at once. */
  function countingGateway(endpoint: string, provider = "opencode-go") {
    const peak = { open: 0, max: 0 };
    return {
      peak,
      getEndpointUrl: () => endpoint,
      getProviderIdentity: () => provider,
      streamChatCompletion() {
        return (async function* () {
          peak.open += 1;
          peak.max = Math.max(peak.max, peak.open);
          await new Promise((resolve) => setTimeout(resolve, 5));
          peak.open -= 1;
          yield { choices: [{ index: 0, delta: { content: "- price: $20/mo" } }] };
          yield { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };
        })();
      }
    };
  }

  async function digestBatch(gateway: ReturnType<typeof countingGateway>): Promise<void> {
    const digest = createWebContentDigester({ gateway: gateway as any, getModelId: () => "m" });
    await Promise.all(
      [1, 2, 3, 4].map((n) => digest(PRICING_PAGE, "find the price", `https://example.com/${n}`))
    );
  }

  it("overlaps a batch on a hosted endpoint", async () => {
    const gateway = countingGateway("https://api.hosted-provider.example/v1");
    await digestBatch(gateway);
    expect(gateway.peak.max).toBe(4);
  });

  it("runs one at a time on a local server that does not report its slots", async () => {
    const gateway = countingGateway("http://127.0.0.1:1/v1", "custom");
    await digestBatch(gateway);
    expect(gateway.peak.max).toBe(1);
  });
});
