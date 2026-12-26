import { afterEach, describe, expect, it, vi } from "vitest";

import { defaultSettings } from "../../settings/default-settings.js";
import { createGateway, getProviderConnectionInfo } from "../provider-factory.js";
import { PROVIDER_REGISTRY } from "../../models/provider-registry.js";
import { ChatgptPlanGateway } from "./chatgpt-plan-gateway.js";
import { replaceChatgptPlanSession } from "./chatgpt-plan-registry.js";
import { ChatgptPlanAuthError, type ChatgptPlanSession } from "./chatgpt-plan-session.js";

// The gateways call undici's own fetch, so the seam is the module, not the global.
const fetchMock = vi.hoisted(() => vi.fn());
vi.mock("undici", async (importOriginal) => ({
  ...(await importOriginal<typeof import("undici")>()),
  fetch: fetchMock
}));

const settings = { ...defaultSettings, provider: "chatgpt" };
const messages = [
  { role: "system" as const, content: "You are Mokun." },
  { role: "user" as const, content: "hi" }
];

function sse(...events: Array<Record<string, unknown>>): Response {
  const body = events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  return new Response(body.join(""), {
    status: 200,
    headers: { "content-type": "text/event-stream" }
  });
}

const textReply = () =>
  sse(
    { type: "response.created", response: { id: "resp_1", model: "gpt-test" } },
    { type: "response.output_text.delta", delta: "o" },
    { type: "response.output_text.delta", delta: "k" },
    {
      type: "response.completed",
      response: { id: "resp_1", usage: { input_tokens: 5, output_tokens: 2, total_tokens: 7 } }
    }
  );

function fakeSession(tokens: string[] = ["token-1"]) {
  const queue = [...tokens];
  const renewed: string[] = [];
  const session = {
    accessToken: vi.fn(async () => queue[0] as string),
    renewAfterRejection: vi.fn(async (rejected: string) => {
      renewed.push(rejected);
      queue.shift();
      return queue[0] as string;
    }),
    peekAccessToken: () => queue[0],
    status: vi.fn(async () => ({ state: "signed_in", planUsageEnabled: true, usageUrl: "" }))
  };
  replaceChatgptPlanSession(session as unknown as ChatgptPlanSession);
  return { session, renewed };
}

function sent(call = 0) {
  const [url, init] = fetchMock.mock.calls[call] as [
    string,
    { headers: Record<string, string>; body?: string }
  ];
  return {
    url,
    headers: new Headers(init.headers),
    body: init.body ? (JSON.parse(init.body) as Record<string, unknown>) : undefined
  };
}

afterEach(() => {
  fetchMock.mockReset();
  replaceChatgptPlanSession(undefined);
});

describe("ChatGPT plan provider", () => {
  it("is a sign-in provider with no key, no catalog flag and a first-party endpoint", () => {
    const meta = PROVIDER_REGISTRY.chatgpt;
    expect(meta).toMatchObject({ signIn: "chatgpt-plan", requiresApiKey: false, isLocal: false });
    expect(meta.keyedCredentials).toBeUndefined();
    expect(getProviderConnectionInfo(settings)).toEqual({
      baseUrl: "https://api.openai.com/v1",
      apiKey: ""
    });
    fakeSession();
    expect(createGateway(settings)).toBeInstanceOf(ChatgptPlanGateway);
    expect(createGateway(settings).getProviderIdentity?.()).toBe("chatgpt");
  });

  it("streams through /responses with the session's bearer, store off, tools in a namespace", async () => {
    fakeSession(["token-1"]);
    fetchMock.mockImplementation(async () => textReply());
    const chunks = [];
    for await (const chunk of createGateway(settings).streamChatCompletion({
      model: "gpt-test",
      messages,
      max_tokens: 4096,
      prompt_cache_key: "mokun-chat",
      tools: [
        {
          type: "function",
          function: { name: "read_file", parameters: { type: "object", properties: {} } }
        }
      ]
    })) {
      chunks.push(chunk);
    }

    const request = sent();
    expect(request.url).toBe("https://api.openai.com/v1/responses");
    expect(request.headers.get("authorization")).toBe("Bearer token-1");
    expect(request.body).toMatchObject({ model: "gpt-test", store: false, stream: true });
    expect(request.body?.instructions).toBe("You are Mokun.");
    expect(request.body?.tools).toEqual([
      {
        type: "namespace",
        name: "mokun",
        description: "Mokun tools",
        tools: [
          { type: "function", name: "read_file", parameters: { type: "object", properties: {} } }
        ]
      }
    ]);
    for (const refused of ["max_output_tokens", "prompt_cache_key", "prompt_cache_retention"]) {
      expect(request.body).not.toHaveProperty(refused);
    }
    expect(chunks.map((chunk) => chunk.choices[0]?.delta?.content ?? "").join("")).toBe("ok");
  });

  it("collects the stream for a call that does not stream, and replays tool calls in the namespace", async () => {
    fakeSession();
    fetchMock.mockImplementation(async () =>
      sse(
        {
          type: "response.output_item.added",
          item: { type: "function_call", call_id: "call_1", name: "read_file", namespace: "mokun" }
        },
        {
          type: "response.function_call_arguments.delta",
          item_id: "call_1",
          delta: '{"path":"a"}'
        },
        { type: "response.completed", response: { id: "resp_2", usage: {} } }
      )
    );
    const response = await createGateway(settings).createChatCompletion({
      model: "gpt-test",
      messages: [
        ...messages,
        {
          role: "assistant",
          content: "",
          tool_calls: [
            { id: "call_0", type: "function", function: { name: "ls", arguments: "{}" } }
          ]
        },
        { role: "tool", tool_call_id: "call_0", content: "a.txt" }
      ]
    });

    expect(sent().body?.stream).toBe(true);
    expect(sent().body?.input).toEqual(
      expect.arrayContaining([
        {
          type: "function_call",
          call_id: "call_0",
          name: "ls",
          arguments: "{}",
          namespace: "mokun"
        },
        { type: "function_call_output", call_id: "call_0", output: "a.txt" }
      ])
    );
    expect(response.choices[0]?.message.tool_calls?.[0]?.function.name).toBe("read_file");
  });

  it("renews the token once when the host rejects it before any output", async () => {
    const { renewed } = fakeSession(["stale", "fresh"]);
    fetchMock
      .mockImplementationOnce(async () => new Response('{"detail":"nope"}', { status: 401 }))
      .mockImplementation(async () => textReply());
    const text = await createGateway(settings).createChatCompletion({
      model: "gpt-test",
      messages
    });
    expect(text.choices[0]?.message.content).toBe("ok");
    expect(renewed).toEqual(["stale"]);
    expect(sent(1).headers.get("authorization")).toBe("Bearer fresh");
  });

  it("lists the models the account shows, from the plan route's own listing shape", async () => {
    fakeSession();
    fetchMock.mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            models: [
              { slug: "gpt-test", display_name: "GPT Test", visibility: "list" },
              { slug: "gpt-hidden", display_name: "Hidden", visibility: "hide" }
            ]
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
    );
    const models = await createGateway(settings).listModels(true);
    expect(models.map((model) => model.id)).toEqual(["gpt-test"]);
    expect(sent().url).toBe("https://api.openai.com/v1/models");
    expect(sent().headers.get("authorization")).toBe("Bearer token-1");
  });

  it("does not fall back to Chat Completions when /responses answers 404", async () => {
    fakeSession();
    fetchMock.mockImplementation(async () => new Response("not found", { status: 404 }));
    await expect(
      createGateway(settings).createChatCompletion({ model: "gpt-test", messages })
    ).rejects.toBeDefined();
    expect(fetchMock.mock.calls.every((call) => String(call[0]).endsWith("/responses"))).toBe(true);
  });

  it("stops with the sign-in error, and sends nothing, while signed out", async () => {
    replaceChatgptPlanSession({
      accessToken: async () => {
        throw new ChatgptPlanAuthError("signed_out");
      },
      peekAccessToken: () => undefined
    } as unknown as ChatgptPlanSession);
    await expect(
      createGateway(settings).createChatCompletion({ model: "gpt-test", messages })
    ).rejects.toMatchObject({ kind: "signed_out" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("aborting a collected completion", () => {
  it("rejects instead of returning the fragment the stream gathered", async () => {
    const controller = new AbortController();
    const inner = {
      setApiKey: () => undefined,
      async *streamChatCompletion() {
        yield { choices: [{ index: 0, delta: { content: "par" }, finish_reason: null }] };
        controller.abort();
      }
    };
    const session = { accessToken: async () => "token-1" } as unknown as ChatgptPlanSession;
    const gateway = new ChatgptPlanGateway(inner as never, session);
    await expect(
      gateway.createChatCompletion({ model: "gpt-test", messages }, controller.signal)
    ).rejects.toThrow("aborted");
  });
});
