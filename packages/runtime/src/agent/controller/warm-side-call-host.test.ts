/**
 * The fast lane's KV evidence: a warm side call asked between two turns rides
 * the live prefix byte for byte, and the history entry that records its result
 * keeps the next turn an extension of the request before it.
 */
import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import type { ChatCompletionChunk } from "../../provider/openai-compatible-gateway.js";
import { AgentOrchestrator } from "../orchestrator/orchestrator.js";
import { AgentStore } from "../store/agent-store.js";
import {
  contentChunk,
  finishChunk,
  type ScriptedRequest
} from "../loop-scenarios/scripted-gateway.js";
import { renderRequestView } from "../orchestrator/prefix-reuse.js";
import { quickEditNotice } from "../../design/design-quick-edit.js";
import { kvSlotLeaseFor, resetKvSlotLeasesForTests } from "../kv-slot-session-guard.js";
import { warmSideCallLane } from "./warm-side-call-host.js";

class Gateway {
  readonly requests: ScriptedRequest[] = [];
  /** What a side call on the conversation gets instead of an answer. */
  drawnOff: string | undefined;
  async *streamChatCompletion(request: ScriptedRequest): AsyncGenerator<ChatCompletionChunk> {
    this.requests.push(structuredClone(request));
    if (this.drawnOff !== undefined && request.tool_choice === "none") {
      if (this.drawnOff) yield contentChunk(this.drawnOff);
      yield finishChunk("stop");
      return;
    }
    yield contentChunk(
      request.tool_choice === "none" ? '{"replacements": []}' : "The page is ready."
    );
    yield finishChunk("stop");
  }
}

const TOOLS = [
  {
    name: "workspace_read",
    description: "Read a file.",
    parameters: { type: "object", properties: { path: { type: "string" } } },
    execute: async () => "ok"
  }
];

/** Everything the server renders before the conversation: kwargs, tools, messages. */
function view(request: ScriptedRequest): string {
  const kwargs = JSON.stringify({
    enable_thinking: request.enable_thinking,
    reasoning_effort: request.reasoning_effort,
    chat_template_kwargs: request.chat_template_kwargs
  });
  return renderRequestView({
    messages: request.messages,
    tools: request.tools as never,
    templateKwargs: kwargs
  });
}

async function liveChat(baseUrl = "") {
  const gateway = new Gateway();
  const workspaceRoot = await makeTempDir("mokun-warm-lane-");
  const orchestrator = new AgentOrchestrator({
    workspaceRoot,
    gateway: gateway as never,
    tools: TOOLS,
    systemPrompt: "You are Mokun.",
    responseMode: "code",
    maxTurns: 4,
    finalQaGateMode: "off",
    modelForRole: async (role: string) => ({
      role,
      modelId: "qwen3.6-35b-a3b",
      source: "default" as const
    })
  } as never);
  const state = { sessionId: "s-1", generating: false, activeModel: "qwen3.6-35b-a3b" };
  const store = { getState: () => state } as unknown as AgentStore;
  const lane = warmSideCallLane(
    { gateway: gateway as never, getProviderBaseUrl: () => baseUrl },
    store,
    { currentOrchestrator: orchestrator, activeOrchestrator: () => orchestrator }
  );
  return { gateway, orchestrator, lane, state };
}

describe("warmSideCallLane", () => {
  it("sends the side call as an append-turn on the last request, then keeps the next turn a prefix of it", async () => {
    const { gateway, orchestrator, lane } = await liveChat();
    await orchestrator.execute("Make me a landing page.", undefined, "main");
    const live = gateway.requests.at(-1)!;

    const answer = await lane.run({ brief: "QUICK EDIT BRIEF", replyTokens: 300 });
    expect(answer).toEqual({ ok: true, text: '{"replacements": []}' });
    const side = gateway.requests.at(-1)!;
    expect(side.tool_choice).toBe("none");
    expect(side.tools).toEqual(live.tools);
    expect(side.messages.slice(0, live.messages.length)).toEqual(live.messages);
    expect(side.messages.at(-1)).toEqual({ role: "user", content: "QUICK EDIT BRIEF" });
    expect(view(side).startsWith(view(live))).toBe(true);

    const notice = quickEditNotice({
      pageRef: "artifacts/home/index.html",
      view: null,
      sentence: "bolder",
      selectors: ["#cta"],
      edits: [{ old: 'class="btn"', new: 'class="btn big"' }]
    });
    expect(lane.noteHistoryFact(notice)).toBe(true);
    // The same fact twice in a row is one entry.
    expect(lane.noteHistoryFact(notice)).toBe(false);

    await orchestrator.execute("Now add a footer.", undefined, "main");
    const next = gateway.requests.at(-1)!;
    expect(next.tool_choice).not.toBe("none");
    expect(
      view(next).startsWith(view(live)),
      "the next turn extends the request before the side call"
    ).toBe(true);
    const texts = next.messages.map((message) => String(message.content));
    const at = texts.findIndex((text) => text.includes("[DESIGN QUICK EDIT]"));
    expect(at, "the history carries the quick edit").toBeGreaterThan(live.messages.length - 1);
    expect(texts.filter((text) => text.includes("[DESIGN QUICK EDIT]"))).toHaveLength(1);
    expect(next.messages[at]!.role).toBe("user");
    expect(texts.at(-1)).toContain("Now add a footer.");
  });

  it("asks a brief that stands on its own again without the conversation that drew the model off it", async () => {
    const { gateway, orchestrator, lane } = await liveChat();
    await orchestrator.execute("Make me a landing page.", undefined, "main");
    gateway.drawnOff = "";
    const before = gateway.requests.length;
    expect(await lane.run({ brief: "BRIEF", replyTokens: 300 })).toEqual({
      ok: false,
      reason: "empty"
    });
    expect(gateway.requests).toHaveLength(before + 1);

    const answer = await lane.run({ brief: "BRIEF", replyTokens: 300, coldToo: true });
    expect(answer).toEqual({ ok: true, text: "The page is ready." });
    expect(gateway.requests.at(-1)!.messages).toEqual([{ role: "user", content: "BRIEF" }]);
  });

  it.each([
    ["http://127.0.0.1:8123/v1", { ok: false, reason: "endpoint_busy" }],
    ["https://api.example.com/v1", { ok: true, text: "The page is ready." }]
  ])("with another chat's turn on %s answers %o", async (baseUrl, expected) => {
    resetKvSlotLeasesForTests();
    const { lane } = await liveChat(baseUrl);
    const ticket = await kvSlotLeaseFor(baseUrl).acquire("s-2");
    try {
      expect(await lane.run({ brief: "BRIEF", replyTokens: 300, coldToo: true })).toEqual(expected);
    } finally {
      ticket.release();
      resetKvSlotLeasesForTests();
    }
  });

  it("refuses while a turn runs, and without a live prefix sends nothing", async () => {
    const { gateway, lane, state } = await liveChat();
    expect(await lane.run({ brief: "b", replyTokens: 10 })).toEqual({ ok: false, reason: "cold" });
    state.generating = true;
    expect(await lane.run({ brief: "b", replyTokens: 10 })).toEqual({
      ok: false,
      reason: "turn_running"
    });
    expect(gateway.requests).toEqual([]);
  });
});
