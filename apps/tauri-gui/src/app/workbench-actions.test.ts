import { describe, expect, it, vi } from "vitest";
import type { ChatStore } from "../application/chat-store.js";
import { createEmailDraftActions } from "./workbench-actions.js";

describe("createEmailDraftActions", () => {
  it("saves into the chat the card stands in, whichever is on screen by then", async () => {
    const executeRaw = vi.fn<ChatStore["executeRaw"]>(async () => ({
      kind: "ok",
      id: "1",
      result: { success: true, mailtoUrl: "mailto:saved" }
    }));
    const draft = { to: [], cc: [], bcc: [], subject: "Harbor plan", body: "Hello" };
    const reply = await createEmailDraftActions({ executeRaw }, "chat-1").update("m1", draft);
    expect(reply).toEqual({ success: true, mailtoUrl: "mailto:saved" });
    expect(executeRaw).toHaveBeenCalledWith(
      "updateEmailDraft",
      { messageId: "m1", draft },
      { sessionId: "chat-1" }
    );
  });
});
