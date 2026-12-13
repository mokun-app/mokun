import { describe, expect, it } from "vitest";

import { hostRequestHeaders } from "./host-cache-policy.js";
import { renderProviderRequest } from "./openai-request-build.js";
import { openRouterRouting } from "./provider-factory.js";
import { resolveRemoteWirePolicy } from "./remote-wire-policy.js";

const request = {
  model: "gpt-5.4",
  messages: [
    { role: "system" as const, content: "You are Mokun." },
    { role: "user" as const, content: "hello" }
  ],
  prompt_cache_key: "mokun-session"
};

function body(target: { baseUrl: string; provider?: string }, model = request.model) {
  return renderProviderRequest({ ...request, model }, true, target).body as Record<string, unknown>;
}

describe("session cache key carriers", () => {
  it("sends the key in the body where the host routes on it, with OpenAI's 24 h retention", () => {
    const openai = body({ baseUrl: "https://api.openai.com/v1", provider: "openai" });
    expect(openai.prompt_cache_key).toBe("mokun-session");
    expect(openai.prompt_cache_retention).toBe("24h");
    for (const target of [
      { baseUrl: "https://res.openai.azure.com/openai/v1", provider: "azure" },
      { baseUrl: "https://api.mistral.ai/v1", provider: "mistral" },
      { baseUrl: "https://api.together.xyz/v1", provider: "together" }
    ]) {
      const rendered = body(target);
      expect(rendered.prompt_cache_key).toBe("mokun-session");
      expect(rendered.prompt_cache_retention).toBeUndefined();
    }
  });

  it("renames it to OpenRouter's sticky-routing session id", () => {
    const rendered = body({ baseUrl: "https://openrouter.ai/api/v1", provider: "openrouter" });
    expect(rendered.session_id).toBe("mokun-session");
    expect(rendered.prompt_cache_key).toBeUndefined();
  });

  it("moves it to a header for xAI and Fireworks, and never sends it to hosts without a carrier", () => {
    for (const [target, header] of [
      [{ baseUrl: "https://api.x.ai/v1", provider: "xai" }, "x-grok-conv-id"],
      [
        { baseUrl: "https://api.fireworks.ai/inference/v1", provider: "fireworks" },
        "x-session-affinity"
      ]
    ] as const) {
      expect(body(target).prompt_cache_key).toBeUndefined();
      expect(hostRequestHeaders(resolveRemoteWirePolicy(target), "mokun-session")).toEqual({
        [header]: "mokun-session"
      });
    }
    expect(
      body({ baseUrl: "https://api.groq.com/openai/v1", provider: "groq" }).prompt_cache_key
    ).toBeUndefined();
    expect(hostRequestHeaders(null, "mokun-session")).toEqual({});
  });

  it("sends OpenCode's required session header, with a stand-in only where the host demands it", () => {
    const opencode = resolveRemoteWirePolicy({
      baseUrl: "https://opencode.ai/inference/go/openai/v1",
      provider: "opencodego"
    });
    expect(hostRequestHeaders(opencode, "mokun-session")).toEqual({
      "User-Agent": "Mokun",
      "x-opencode-session": "mokun-session"
    });
    expect(hostRequestHeaders(opencode, undefined, "mokun-stand-in")).toEqual({
      "User-Agent": "Mokun",
      "x-opencode-session": "mokun-stand-in"
    });
    const fireworks = resolveRemoteWirePolicy({
      baseUrl: "https://api.fireworks.ai/inference/v1",
      provider: "fireworks"
    });
    expect(hostRequestHeaders(fireworks, undefined, "mokun-stand-in")).toEqual({});
  });

  it("recognizes the OpenCode host behind a custom provider too", () => {
    const custom = resolveRemoteWirePolicy({
      baseUrl: "https://opencode.ai/inference/go/openai/v1",
      provider: "custom"
    });
    expect(custom?.cacheAffinity).toEqual({ header: "x-opencode-session", required: true });
  });
});

describe("OpenRouter routing and Claude caching", () => {
  const openrouter = { baseUrl: "https://openrouter.ai/api/v1", provider: "openrouter" };

  it("marks the system prompt and turns on automatic caching for Claude, without touching history", () => {
    const messages = request.messages.map((message) => ({ ...message }));
    const rendered = renderProviderRequest(
      { ...request, messages, model: "anthropic/claude-sonnet-5-5" },
      true,
      openrouter
    ).body as Record<string, unknown>;
    expect(rendered.cache_control).toEqual({ type: "ephemeral" });
    // Default thinking on: OpenRouter's reasoning object, not the reasoning_effort shorthand.
    expect(rendered.reasoning).toEqual({ enabled: true });
    expect(rendered.reasoning_effort).toBeUndefined();
    expect((rendered.messages as Array<{ content: unknown }>)[0]!.content).toEqual([
      { type: "text", text: "You are Mokun.", cache_control: { type: "ephemeral" } }
    ]);
    expect(messages[0]!.content).toBe("You are Mokun.");
    expect(body(openrouter, "openai/gpt-5.4").cache_control).toBeUndefined();
  });

  it("pins the upstream order without fallback, and sends the app name", () => {
    const routing = openRouterRouting("anthropic, google-vertex anthropic");
    expect(routing).toEqual({ order: ["anthropic", "google-vertex"], allow_fallbacks: false });
    expect(openRouterRouting("  ")).toBeUndefined();
    const rendered = renderProviderRequest(request, true, { ...openrouter, routing: routing! })
      .body as Record<string, unknown>;
    expect(rendered.provider).toEqual(routing);
    const groq = renderProviderRequest(request, true, {
      baseUrl: "https://api.groq.com/openai/v1",
      provider: "groq",
      routing: routing!
    }).body as Record<string, unknown>;
    expect(groq.provider).toBeUndefined();
    expect(hostRequestHeaders(resolveRemoteWirePolicy(openrouter), undefined)).toEqual({
      "X-Title": "Mokun"
    });
  });
});
