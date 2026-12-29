import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { AgentController } from "../controller/agent-controller.js";
import { AgentStore } from "../store/agent-store.js";
import {
  DEFAULT_PERSONALIZATION,
  type PersonalizationSettings
} from "../../settings/app-settings.js";
import type { ChatCompletionChunk } from "../../provider/openai-compatible-gateway.js";

const chunk = (content: string): ChatCompletionChunk => ({
  choices: [{ index: 0, delta: { content }, finish_reason: null }]
});
const finish = (): ChatCompletionChunk => ({
  choices: [{ index: 0, delta: {}, finish_reason: "stop" }]
});

/** A real controller over a recording gateway: msg0 is what the model is served. */
function harness() {
  const served: string[] = [];
  const requests: string[][] = [];
  let personalization: PersonalizationSettings = { ...DEFAULT_PERSONALIZATION };
  const store = new AgentStore({ activeModel: "test", providerHealth: "healthy" });
  const controller = new AgentController(store, {
    gateway: {
      async *streamChatCompletion(request: {
        messages: Array<{ role: string; content?: unknown }>;
      }) {
        const first = request.messages[0];
        requests.push(request.messages.map((message) => String(message.content)));
        if (first?.role === "system") served.push(String(first.content));
        yield chunk("Done.");
        yield finish();
      }
    } as never,
    selectionStore: {
      getModelForRole: async (role: string) => ({ role, modelId: "test", source: "default" })
    } as never,
    workspaceRoot: makeTempDirSync("mokun-msg0-baseline-"),
    getWorkspaceSummary: () => "[MOKUN_CHAT_MODE]\nChat project: Bakery",
    getPersonalization: () => personalization,
    docsyncManager: {} as never,
    executeBuiltinTool: async () => ""
  });
  return {
    controller,
    served,
    requests,
    setPersonalization: (next: Partial<PersonalizationSettings>) => {
      personalization = { ...DEFAULT_PERSONALIZATION, ...next };
    }
  };
}

describe("msg0 carries the current Context Epoch baseline", () => {
  it("serves the replaced baseline on the first submit after a restore with a pending replace", async () => {
    const before = harness();
    before.setPersonalization({ aboutUser: "Maren builds model railways." });
    await before.controller.sendComposer("hello");
    expect(before.served.at(-1)).toContain("Maren builds model railways.");
    const persisted = before.controller.getPersistedContextEpoch();
    expect(persisted).not.toBeNull();

    // The conversation was compacted, the app restarted before the next submit,
    // and the user edited their preferences meanwhile.
    const after = harness();
    after.setPersonalization({ aboutUser: "Tomas restores clocks." });
    after.controller.restoreHistory([]);
    expect(after.controller.hydrateContextEpoch({ ...persisted, replacePending: true })).toBe(true);
    await after.controller.sendComposer("hello again");

    const msg0 = after.served.at(-1)!;
    expect(msg0).toContain("Tomas restores clocks.");
    expect(msg0).not.toContain("Maren builds model railways.");
  });

  it("serves the fresh baseline after the epoch is reset under a warm prompt cache", async () => {
    const run = harness();
    run.setPersonalization({ aboutUser: "Maren builds model railways." });
    await run.controller.sendComposer("hello");

    // Rewind drops the epoch state; the preferences changed since the first submit.
    run.setPersonalization({ aboutUser: "Tomas restores clocks." });
    run.controller.truncateConversationHistory([]);
    await run.controller.sendComposer("hello again");

    const msg0 = run.served.at(-1)!;
    expect(msg0).toContain("Tomas restores clocks.");
    expect(msg0).not.toContain("Maren builds model railways.");
  });

  it("names the chat project once, behind the system prompt", async () => {
    const run = harness();
    await run.controller.sendComposer("hello");
    const [msg0, ...rest] = run.requests.at(-1)!;
    expect(msg0).not.toContain("Chat project: Bakery");
    expect(msg0).not.toMatch(/^(CHAT STORAGE|WORKSPACE):/m);
    expect(rest.filter((text) => text.includes("Chat project: Bakery"))).toHaveLength(1);
  });
});
