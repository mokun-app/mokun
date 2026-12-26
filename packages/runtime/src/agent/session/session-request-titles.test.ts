import { describe, expect, it } from "vitest";

import type { ProviderGateway } from "../../models/provider-types.js";
import { AgentStore } from "../store/agent-store.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import { deriveConversationOutline } from "../presentation/conversation-outline.js";
import {
  parseRequestTitles,
  pendingRequestTitles,
  requestTitlesBrief,
  runRequestTitleFork
} from "./session-request-titles.js";

const LONG = "Please rework the invoice export so that every line carries its tax rate";

function user(id: string, text: string, extra: Partial<StoreMessage> = {}): StoreMessage {
  return { id, order: Number(id.slice(1)), role: "user", text, createdAt: 1, ...extra };
}

function chat(texts: string[]): StoreMessage[] {
  return texts.map((text, i) => user(`u${i + 1}`, text));
}

describe("pendingRequestTitles", () => {
  it("lists only long requests, newest four", () => {
    const messages = chat([
      `${LONG} one`,
      "short ask",
      ...[2, 3, 4, 5, 6].map((n) => `${LONG} ${n}`)
    ]);
    expect(pendingRequestTitles("s", messages).map((p) => p.id)).toEqual(["u4", "u5", "u6", "u7"]);
  });

  it("is empty without enough entries, with chapters, and for titled requests", () => {
    expect(pendingRequestTitles("s", chat([LONG, LONG]))).toEqual([]);
    const marked = [
      ...chat([LONG, LONG, LONG]),
      {
        id: "t1",
        order: 9,
        role: "tool",
        text: "",
        createdAt: 2,
        presentation: { chapter: { title: "Chapter" } }
      } as unknown as StoreMessage
    ];
    expect(pendingRequestTitles("s", marked)).toEqual([]);
    const titled = chat([LONG, LONG, LONG]).map((m) => ({ ...m, requestTitle: "Tax rates" }));
    expect(pendingRequestTitles("s", titled)).toEqual([]);
  });

  it("skips control messages", () => {
    const messages = [...chat([LONG, LONG]), user("u3", LONG, { audience: "control" })];
    expect(pendingRequestTitles("s", messages)).toEqual([]);
  });
});

describe("parseRequestTitles", () => {
  const pending = [
    { id: "u1", line: "a" },
    { id: "u2", line: "b" },
    { id: "u3", line: "c" }
  ];

  it("maps numbered lines to request ids and cleans each title", () => {
    const reply = '1. "Steuersatz im Export".\n2) Dark mode fix\n9. ignored\nnoise';
    expect(parseRequestTitles(reply, pending)).toEqual(
      new Map([
        ["u1", "Steuersatz im Export"],
        ["u2", "Dark mode fix"]
      ])
    );
  });

  it("drops thinking blocks and in-band tool calls", () => {
    expect(parseRequestTitles("<think>1. nope</think>\n3. Real title", pending)).toEqual(
      new Map([["u3", "Real title"]])
    );
    expect(parseRequestTitles("<tool_call>{}</tool_call>", pending).size).toBe(0);
  });
});

describe("requestTitlesBrief", () => {
  it("numbers the requests after the instructions", () => {
    const brief = requestTitlesBrief([
      { id: "u1", line: "first" },
      { id: "u2", line: "second" }
    ]);
    expect(brief.endsWith("1. first\n2. second")).toBe(true);
  });
});

describe("outline integration", () => {
  it("shows a stored title in place of the clipped request", () => {
    const store = new AgentStore({ messages: chat([LONG, LONG, LONG]) });
    store.setRequestTitles(new Map([["u2", "Tax rates"]]));
    store.setRequestTitles(new Map([["u2", "Ignored second title"]]));
    const entries = deriveConversationOutline(store.getState().messages)?.entries ?? [];
    expect(entries.map((e) => e.title)).toEqual([LONG, "Tax rates", LONG]);
  });
});

describe("runRequestTitleFork", () => {
  it("sends the brief as a trailing user turn and titles the live chat", async () => {
    const requests: Array<{ messages: Array<{ role: string; content: unknown }> }> = [];
    const gateway = {
      createChatCompletion: async (request: (typeof requests)[number]) => {
        requests.push(request);
        return {
          id: "r",
          model: "local",
          choices: [
            {
              index: 0,
              finish_reason: "stop",
              message: { role: "assistant", content: "1. Tax rate column" }
            }
          ]
        };
      }
    } as unknown as ProviderGateway;
    const store = new AgentStore({ messages: chat([LONG, LONG, LONG]) });
    const prefix = [{ role: "system" as const, content: "sys" }];
    const pending = pendingRequestTitles("not-a-stored-session", store.getState().messages).slice(
      0,
      1
    );
    const titled = await runRequestTitleFork({
      sessionId: "not-a-stored-session",
      store,
      pending,
      prefix,
      serving: { gateway, modelId: "local" },
      signal: new AbortController().signal
    });
    expect(titled).toBe(1);
    expect(requests[0]?.messages.slice(0, 1)).toEqual(prefix);
    expect(store.getState().messages[0]?.requestTitle).toBe("Tax rate column");
    expect(prefix).toHaveLength(1);
  });
});

describe("retry cap", () => {
  it("stops offering a request after its side calls failed twice", async () => {
    const failing = {
      createChatCompletion: async () => {
        throw new Error("model down");
      }
    } as unknown as ProviderGateway;
    const store = new AgentStore({ messages: chat([LONG, LONG, LONG]) });
    const run = async () =>
      runRequestTitleFork({
        sessionId: "cap-session",
        store,
        pending: pendingRequestTitles("cap-session", store.getState().messages),
        prefix: [{ role: "system" as const, content: "sys" }],
        serving: { gateway: failing, modelId: "local" },
        signal: new AbortController().signal
      });
    expect(pendingRequestTitles("cap-session", store.getState().messages)).toHaveLength(3);
    await run();
    expect(pendingRequestTitles("cap-session", store.getState().messages)).toHaveLength(3);
    await run();
    expect(pendingRequestTitles("cap-session", store.getState().messages)).toEqual([]);
    expect(pendingRequestTitles("other-session", store.getState().messages)).toHaveLength(3);
  });
});
