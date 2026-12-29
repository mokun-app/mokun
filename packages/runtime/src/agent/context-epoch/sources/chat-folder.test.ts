import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { AgentController } from "../../controller/agent-controller.js";
import { AgentStore } from "../../store/agent-store.js";
import type { ChatCompletionChunk } from "../../../provider/openai-compatible-gateway.js";
import { AmbientInputStore, createDefaultContextSourceRegistry } from "../index.js";
import { createChatFolderContextSource, type ChatFolderFacts } from "./chat-folder.js";

type Served = Array<{ role: string; content: string }>;

const WORKSPACE = makeTempDirSync("mokun-chat-folder-");

/** A real controller for one chat of a project, over a gateway that records what the model is served. */
function chat(folder: ChatFolderFacts) {
  const served: Served[] = [];
  const store = new AgentStore({ activeModel: "test", providerHealth: "healthy" });
  const controller = new AgentController(store, {
    gateway: {
      async *streamChatCompletion(request: { messages: Served }) {
        served.push(structuredClone(request.messages));
        yield {
          choices: [{ index: 0, delta: { content: "Done." }, finish_reason: null }]
        } as ChatCompletionChunk;
        yield {
          choices: [{ index: 0, delta: {}, finish_reason: "stop" }]
        } as ChatCompletionChunk;
      }
    } as never,
    selectionStore: {
      getModelForRole: async (role: string) => ({ role, modelId: "test", source: "default" })
    } as never,
    workspaceRoot: WORKSPACE,
    getWorkspaceSummary: () => "[MOKUN_CHAT_MODE]\nProject purpose: Bird notes.",
    getChatFolder: () => folder,
    docsyncManager: {} as never,
    executeBuiltinTool: async () => ""
  });
  return { controller, store, served };
}

const facts = (id: string): ChatFolderFacts => ({ root: `/notes/chats/${id}`, keptFiles: [] });
const tellsFolder = (message: { content: string }) => message.content.includes("[CHAT FOLDER]");

describe("the chat's own folder in the request", () => {
  it("stands in its own user message, after a head that is the same in every chat", async () => {
    const [first, second] = [chat(facts("a")), chat(facts("b"))];
    await first.controller.sendComposer("Name one bird.");
    await second.controller.sendComposer("Count to three.");
    const [a, b] = [first.served[0]!, second.served[0]!];
    const at = a.findIndex(tellsFolder);

    expect(a[at]).toMatchObject({ role: "user" });
    expect(a[at]!.content).toContain("/notes/chats/a");
    expect(b[at]!.content).toContain("/notes/chats/b");
    expect(JSON.stringify(a.slice(0, at))).toBe(JSON.stringify(b.slice(0, at)));
    expect(a.slice(0, at).every((message) => message.role === "system")).toBe(true);
    expect(a.at(-1)).toMatchObject({ role: "user", content: "Name one bird." });
  });

  it("is told once, and again when the chat is continued after a restart", async () => {
    const before = chat(facts("a"));
    await before.controller.sendComposer("Name one bird.");
    await before.controller.sendComposer("Another one.");
    expect(before.served.at(-1)!.filter(tellsFolder)).toHaveLength(1);

    const after = chat(facts("a"));
    after.controller.restoreHistory(before.store.getState().messages);
    after.controller.hydrateContextEpoch(before.controller.getPersistedContextEpoch());
    await after.controller.sendComposer("And a third.");
    const served = after.served[0]!;
    expect(served.filter(tellsFolder)).toHaveLength(1);
    expect(served.some((message) => message.content.includes("[CURRENT DATE]"))).toBe(true);
    expect(served.at(-1)!.content).toBe("And a third.");
  });

  it("is told again after a compaction folded it away", async () => {
    const run = chat(facts("a"));
    for (let i = 0; i < 8; i += 1) await run.controller.sendComposer(`Name bird number ${i}.`);
    await run.controller.sendComposer("/compact");
    expect(run.store.getState().messages.at(-1)?.text).toContain("Context compacted");
    const before = run.served.length;
    await run.controller.sendComposer("And one more.");
    const next = run.served[before]!;
    expect(next.some((message) => message.content === "Name bird number 0.")).toBe(false);
    expect(next.filter(tellsFolder)).toHaveLength(1);
    expect(next.filter((message) => message.content.includes("[CURRENT DATE]"))).toHaveLength(1);
  });
});

describe("mokun/chat-folder", () => {
  const source = createChatFolderContextSource(new AmbientInputStore());
  const kept = { from: "artifacts/dash/", abs: "/notes/library/dash" };

  it("names what the chat kept in the project, and what is no longer kept", () => {
    const filled = { ...facts("a"), keptFiles: [kept] };
    expect(source.renderBaseline(facts("a"))).not.toContain("Kept in the project");
    expect(source.renderUpdate(facts("a"), filled)).toContain(
      "- artifacts/dash/ → /notes/library/dash"
    );
    const emptied = source.renderUpdate(filled, facts("a"));
    expect(emptied).toContain("[CHAT FOLDER] /notes/chats/a");
    expect(emptied).toContain("No longer kept in the project: artifacts/dash/");
  });

  it("is told before the working folder that takes precedence over it", () => {
    const chatSources = createDefaultContextSourceRegistry()
      .ordered()
      .filter((entry) => entry.placement === "chat")
      .map((entry) => entry.key);
    expect(chatSources.slice(0, 4)).toEqual([
      "mokun/env",
      "mokun/date",
      "mokun/chat-folder",
      "mokun/folder"
    ]);
  });
});
