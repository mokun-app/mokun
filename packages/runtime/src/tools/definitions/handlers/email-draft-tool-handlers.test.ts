import { describe, expect, it } from "vitest";
import { handleEmailDraftTool } from "./email-draft-tool-handlers.js";

describe("handleEmailDraftTool", () => {
  it("confirms a draft and tells the model the card carries the text", () => {
    const result = JSON.parse(handleEmailDraftTool("draft_email", { body: "Hallo" }) ?? "");
    expect(result.success).toBe(true);
    expect(result.note).toContain("Do not repeat");
  });

  it("errors when there is nothing to draft", () => {
    const result = JSON.parse(handleEmailDraftTool("draft_email", { to: "a@example.com" }) ?? "");
    expect(result.success).toBe(false);
  });

  it("ignores other tools", () => {
    expect(handleEmailDraftTool("mark_chapter", {})).toBeNull();
  });
});
