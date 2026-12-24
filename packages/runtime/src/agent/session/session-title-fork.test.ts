import { mkdir } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import type { ProviderGateway } from "../../provider/provider-types.js";
import {
  replaceDerivedSessionTitle,
  runSessionTitleFork,
  sessionTitlePending,
  titleFromReply,
  visibleTitleReply
} from "./session-title-fork.js";
import {
  defaultSettings,
  getSessionsDir,
  loadSession,
  renameSession,
  saveSession
} from "../theme.js";

const previousHome = process.env.HOME;

const FIRST_ASK = "Can you help me plan a three day trip to Lisbon in May with two kids";

function saveChat(id: string, messages: Array<{ role: string; text: string }>): void {
  saveSession(
    id,
    { messages: messages.map((m, index) => ({ ...m, createdAt: index + 1 })) },
    defaultSettings,
    "/tmp/project"
  );
}

function replyingGateway(content: string, finishReason = "stop") {
  const requests: Array<{ messages: unknown[]; max_tokens?: number }> = [];
  const gateway = {
    createChatCompletion: async (request: { messages: unknown[]; max_tokens?: number }) => {
      requests.push(request);
      return {
        id: "r1",
        model: "local",
        choices: [
          { index: 0, message: { role: "assistant", content }, finish_reason: finishReason }
        ]
      };
    }
  } as unknown as ProviderGateway;
  return { gateway, requests };
}

const PREFIX = [
  { role: "system" as const, content: "You are a helpful assistant." },
  { role: "user" as const, content: FIRST_ASK },
  { role: "assistant" as const, content: "Here is a plan." }
];

describe("session title fork", () => {
  beforeEach(async () => {
    process.env.HOME = await makeTempDir("mokun-title-home-");
    await mkdir(getSessionsDir(), { recursive: true });
  });

  afterEach(() => {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
  });

  it("is pending only after the first answer while the title is derived", () => {
    const asked = [{ role: "user", text: FIRST_ASK }];
    const answered = [...asked, { role: "assistant", text: "Here is a plan." }];
    saveChat("pending-chat", asked);
    expect(sessionTitlePending("pending-chat", asked)).toBe(false);
    expect(sessionTitlePending("pending-chat", answered)).toBe(true);
    expect(sessionTitlePending("unsaved-chat", answered)).toBe(false);

    const later = [
      ...answered,
      { role: "user", text: "And a rainy day option?" },
      { role: "assistant", text: "Sure." },
      { role: "user", text: "Thanks" }
    ];
    expect(sessionTitlePending("pending-chat", later)).toBe(false);

    renameSession("pending-chat", "Lisbon");
    expect(sessionTitlePending("pending-chat", answered)).toBe(false);
  });

  it("stores the model title without moving the chat in the sidebar", async () => {
    saveChat("titled-chat", [
      { role: "user", text: FIRST_ASK },
      { role: "assistant", text: "Here is a plan." }
    ]);
    const before = loadSession("titled-chat")?.updatedAt;
    const { gateway, requests } = replyingGateway("**Lisbon family trip in May.**");

    const title = await runSessionTitleFork({
      sessionId: "titled-chat",
      prefix: PREFIX,
      serving: { gateway, modelId: "local" },
      signal: new AbortController().signal
    });

    expect(title).toBe("Lisbon family trip in May");
    expect(loadSession("titled-chat")?.title).toBe("Lisbon family trip in May");
    expect(loadSession("titled-chat")?.updatedAt).toBe(before);
    // Isolated form: the chat prefix stays the front of the prompt, the brief goes last.
    expect(requests[0]?.messages.slice(0, PREFIX.length)).toEqual(PREFIX);
  });

  it("never replaces a rename, and keeps the derived title on an unusable reply", async () => {
    saveChat("renamed-chat", [
      { role: "user", text: FIRST_ASK },
      { role: "assistant", text: "Here is a plan." }
    ]);
    renameSession("renamed-chat", "Spring holiday");
    expect(replaceDerivedSessionTitle("renamed-chat", "Lisbon family trip")).toBe(false);
    expect(loadSession("renamed-chat")?.title).toBe("Spring holiday");

    saveChat("cut-chat", [
      { role: "user", text: FIRST_ASK },
      { role: "assistant", text: "Here is a plan." }
    ]);
    const derived = loadSession("cut-chat")?.title;
    const cut = replyingGateway("Lisbon family", "length");
    await runSessionTitleFork({
      sessionId: "cut-chat",
      prefix: PREFIX,
      serving: { gateway: cut.gateway, modelId: "local" },
      signal: new AbortController().signal
    });
    expect(loadSession("cut-chat")?.title).toBe(derived);
  });

  it("cuts a title request at its deadline instead of waiting for a late answer", async () => {
    saveChat("slow-chat", [
      { role: "user", text: FIRST_ASK },
      { role: "assistant", text: "Here is a plan." }
    ]);
    const derived = loadSession("slow-chat")?.title;
    const deadline = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline.signal);
    let sawAbort = false;
    const gateway = {
      createChatCompletion: (_request: unknown, signal: AbortSignal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            sawAbort = true;
            reject(new Error("aborted"));
          });
        })
    } as unknown as ProviderGateway;
    const pending = runSessionTitleFork({
      sessionId: "slow-chat",
      prefix: PREFIX,
      serving: { gateway, modelId: "local" },
      signal: new AbortController().signal
    });
    deadline.abort();
    expect(await pending).toBeUndefined();
    expect(sawAbort).toBe(true);
    expect(loadSession("slow-chat")?.title).toBe(derived);
    timeout.mockRestore();
  });

  it("reads past leaked thinking and refuses a tool call", () => {
    expect(titleFromReply("<think>The user wants a trip plan.</think>\nLisbon family trip")).toBe(
      "Lisbon family trip"
    );
    expect(titleFromReply("<think>still reasoning about it")).toBeUndefined();
    expect(titleFromReply('<tool_call>{"name":"web_search"}</tool_call>')).toBeUndefined();
  });
});

describe("visibleTitleReply", () => {
  it("drops a foreign thinking block and keeps a delimiter quoted as code", () => {
    expect(visibleTitleReply("<seed:think>short</seed:think>Menu plan")).toBe("Menu plan");
    expect(visibleTitleReply("Parsing `<seed:think>` tags")).toBe("Parsing `<seed:think>` tags");
  });
});
