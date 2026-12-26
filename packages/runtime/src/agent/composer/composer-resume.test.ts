import { describe, expect, it } from "vitest";

import { attachmentOnlyText, buildResumePrompt, lastUserTextForResume } from "./composer-resume.js";
import { renderSessionMessage } from "../session/session-messages.js";
import type { AgentState } from "../../contracts/agent-state.js";
import type { StoreMessage } from "../../contracts/store-message.js";

function row(order: number, text: string, extra: Partial<StoreMessage> = {}): StoreMessage {
  return { id: `m${order}`, order, createdAt: order, role: "user", text, ...extra };
}

function stateOf(messages: StoreMessage[]): AgentState {
  return { messages, todos: [] } as unknown as AgentState;
}

describe("resume prompt", () => {
  const origin = { sessionId: "sess-peer", hop: 1 };
  const messages = [
    row(1, "Migrate the settings store"),
    row(2, renderSessionMessage("Use the new schema", origin), { fromSession: origin })
  ];

  it("quotes the user's own latest message, never a session's", () => {
    expect(lastUserTextForResume(stateOf(messages))).toBe("Migrate the settings store");
    const prompt = buildResumePrompt(stateOf(messages));
    expect(prompt).toContain("Latest user message:\nMigrate the settings store");
    expect(prompt).not.toContain("Use the new schema");
  });

  it("names no user message when only sessions wrote", () => {
    expect(buildResumePrompt(stateOf([messages[1]!]))).not.toContain("Latest user message");
  });
});

describe("attachment-only submit text", () => {
  const image = (originalPath: string) =>
    ({ originalPath }) as unknown as Parameters<typeof attachmentOnlyText>[0][number];
  const doc = (filename: string) =>
    ({ filename }) as unknown as Parameters<typeof attachmentOnlyText>[1][number];

  it.each([
    ["Latin", "report.pdf", "photo.png"],
    ["Han", "报告.pdf", "照片.png"],
    ["Cyrillic", "отчёт.pdf", "фото.png"]
  ])(
    "is a bracketed list of the file names, in no language (%s)",
    (_script, docName, imageName) => {
      expect(attachmentOnlyText([image(`/tmp/in/${imageName}`)], [doc(docName)])).toBe(
        `[attached: ${docName}, ${imageName}]`
      );
    }
  );

  it("is empty without attachments", () => {
    expect(attachmentOnlyText([], [])).toBe("");
  });
});
