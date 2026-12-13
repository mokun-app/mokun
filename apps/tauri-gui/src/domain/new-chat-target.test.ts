import { describe, expect, it } from "vitest";
import { SHARED_CHAT_PROJECT_ID, newChatParams } from "./new-chat-target.js";

describe("newChatParams", () => {
  it("starts a chat without a project from every plain entry point of the chat tree", () => {
    expect(newChatParams({ chatTree: true })).toEqual({ chatProjectId: SHARED_CHAT_PROJECT_ID });
  });

  it("starts in a project only when its own row asks", () => {
    expect(newChatParams({ chatTree: true, chatProjectId: "p-garden" })).toEqual({
      chatProjectId: "p-garden"
    });
  });

  it("never gives an incognito chat a project", () => {
    expect(newChatParams({ chatTree: true, incognito: true })).toEqual({ incognito: true });
    expect(newChatParams({ chatTree: true, incognito: true, chatProjectId: "p-garden" })).toEqual({
      incognito: true
    });
  });

  it("leaves Code and the Design tab to the runtime's default", () => {
    expect(newChatParams({ chatTree: false })).toBeUndefined();
    expect(newChatParams({ chatTree: false, incognito: true })).toEqual({ incognito: true });
  });
});
