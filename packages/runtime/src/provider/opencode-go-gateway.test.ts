import { afterEach, describe, expect, it, vi } from "vitest";

import { defaultSettings } from "../settings/default-settings.js";
import { createGateway } from "./provider-factory.js";

// The gateways call undici's own fetch, so the seam is the module, not the global.
const fetchMock = vi.hoisted(() => vi.fn());
vi.mock("undici", async (importOriginal) => ({
  ...(await importOriginal<typeof import("undici")>()),
  fetch: fetchMock
}));

const messages = [{ role: "user" as const, content: "hi" }];

function completion(): Response {
  return new Response(
    JSON.stringify({
      id: "chatcmpl-1",
      model: "kimi-k3",
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "ok" } }]
    }),
    { status: 200, headers: { "content-type": "application/json" } }
  );
}

function goGateway() {
  return createGateway({
    ...defaultSettings,
    provider: "opencodego",
    providerApiKeys: { opencodego: "oc_sk_test" }
  });
}

/** The URL, headers and JSON body of the first chat request a stubbed fetch saw. */
function firstRequest() {
  const [url, init] = fetchMock.mock.calls[0] as [
    string,
    { headers: Record<string, string>; body: string }
  ];
  return {
    url: String(url),
    headers: new Headers(init.headers),
    body: JSON.parse(init.body) as Record<string, unknown>
  };
}

describe("OpenCode Go gateway", () => {
  afterEach(() => fetchMock.mockReset());

  it("posts to the Go route as Mokun with the chat's session header and bearer key", async () => {
    fetchMock.mockImplementation(async () => completion());

    await goGateway().createChatCompletion({
      model: "kimi-k3",
      messages,
      prompt_cache_key: "mokun-chat-1"
    });

    const sent = firstRequest();
    expect(sent.url).toBe("https://opencode.ai/inference/go/openai/v1/chat/completions");
    expect(sent.headers.get("user-agent")).toBe("Mokun");
    expect(sent.headers.get("x-opencode-session")).toBe("mokun-chat-1");
    expect(sent.headers.get("authorization")).toBe("Bearer oc_sk_test");
    expect(sent.body.prompt_cache_key).toBeUndefined();
  });

  it("gives a call outside any chat one stable session of its own, per gateway", async () => {
    fetchMock.mockImplementation(async () => completion());
    const gateway = goGateway();

    await gateway.createChatCompletion({ model: "kimi-k3", messages });
    await gateway.createChatCompletion({ model: "kimi-k3", messages });
    await goGateway().createChatCompletion({ model: "kimi-k3", messages });

    const sessions = fetchMock.mock.calls.map((call) => {
      const init = call[1] as { headers: Record<string, string> };
      return new Headers(init.headers).get("x-opencode-session");
    });
    expect(sessions[0]).toMatch(/^mokun-/);
    expect(sessions[1]).toBe(sessions[0]);
    expect(sessions[2]).not.toBe(sessions[0]);
  });
});
