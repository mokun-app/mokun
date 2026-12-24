import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { AgentController } from "../../controller/agent-controller.js";
import { AgentStore } from "../../store/agent-store.js";
import {
  buildEmailDraftPresentation,
  type EmailDraftFields
} from "../../presentation/email-draft.js";
import type { ChatCompletionChunk } from "../../../provider/openai-compatible-gateway.js";

type Served = Array<{ role: string; content: string }>;

const WORKSPACE = makeTempDirSync("mokun-email-drafts-");
const MAIL: EmailDraftFields = {
  to: ["pier@example.com"],
  cc: [],
  bcc: [],
  subject: "Berth 3",
  body: "Is berth 3 free?"
};

/** A real controller over a gateway that records what the model is served. */
function chat() {
  const served: Served[] = [];
  const store = new AgentStore({ activeModel: "test", providerHealth: "healthy" });
  const controller = new AgentController(store, {
    gateway: {
      async *streamChatCompletion(request: { messages: Served }) {
        served.push(structuredClone(request.messages));
        yield {
          choices: [{ index: 0, delta: { content: "Done." }, finish_reason: null }]
        } as ChatCompletionChunk;
        yield { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] } as ChatCompletionChunk;
      }
    } as never,
    selectionStore: {
      getModelForRole: async (role: string) => ({ role, modelId: "test", source: "default" })
    } as never,
    workspaceRoot: WORKSPACE,
    getWorkspaceSummary: () => "[MOKUN_CHAT_MODE]",
    docsyncManager: {} as never,
    executeBuiltinTool: async () => ""
  });
  /** Puts a card on the first answer (`editedAt` unset: as the model drafted it). */
  const card = (index: number, fields: EmailDraftFields, editedAt?: number) =>
    store.setState((prev) => {
      const answers = prev.messages.filter((message) => message.role === "assistant");
      const id = answers[index]!.id;
      return {
        ...prev,
        messages: prev.messages.map((message) =>
          message.id === id
            ? {
                ...message,
                presentation: {
                  ...message.presentation,
                  emailDraft: buildEmailDraftPresentation(fields, editedAt)
                } as NonNullable<typeof message.presentation>
              }
            : message
        )
      };
    });
  const notices = () =>
    served.at(-1)!.filter((message) => message.content.includes("[EMAIL DRAFTS]"));
  return { controller, card, notices, served };
}

describe("an e-mail card the user edited", () => {
  it("is told once with its current text, before the next message", async () => {
    const run = chat();
    await run.controller.sendComposer("Draft a mail about berth 3.");
    run.card(0, MAIL);
    await run.controller.sendComposer("Thanks.");
    expect(run.notices(), "the model's own text needs no notice").toHaveLength(0);

    run.card(0, { ...MAIL, subject: "Berth 3 on Saturday" }, 1_000);
    await run.controller.sendComposer("Make it friendlier.");
    expect(run.notices()).toHaveLength(1);
    expect(run.notices()[0]!.content).toContain('"subject":"Berth 3 on Saturday"');
    expect(run.served.at(-1)!.at(-1)!.content).toBe("Make it friendlier.");

    await run.controller.sendComposer("And now?");
    expect(run.notices(), "unchanged: nothing new to tell").toHaveLength(1);
  });

  it("tells a later edit of one card without repeating the other", async () => {
    const run = chat();
    await run.controller.sendComposer("Draft a mail about berth 3.");
    await run.controller.sendComposer("Draft one about the crane.");
    run.card(0, { ...MAIL, subject: "Berth 3 on Saturday" }, 1_000);
    await run.controller.sendComposer("Go on.");
    run.card(1, { ...MAIL, subject: "Crane inspection" }, 2_000);
    await run.controller.sendComposer("Go on.");
    const told = run.notices().map((message) => message.content);
    expect(told).toHaveLength(2);
    expect(told[1]).toContain("Crane inspection");
    expect(told[1]).not.toContain("Berth 3 on Saturday");
  });
});
