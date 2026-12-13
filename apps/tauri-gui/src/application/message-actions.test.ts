import { describe, expect, it } from "vitest";
import { availableActionsFor } from "./message-actions.js";
import { readChatMessage, type ChatMessage } from "../domain/presentation.js";

function message(partial: Partial<ChatMessage> & Pick<ChatMessage, "id" | "role">): ChatMessage {
  return { order: 0, text: "", createdAt: 0, audience: "user", ...partial };
}

describe("availableActionsFor", () => {
  it("paints copy and what the runtime offered on the row", () => {
    const user = message({ id: "u", role: "user", actions: ["edit", "fork", "rewind"] });
    expect(availableActionsFor(user)).toEqual(["copy", "edit", "fork", "rewind"]);
    const answer = message({ id: "a", role: "assistant", actions: ["regenerate"] });
    expect(availableActionsFor(answer)).toEqual(["copy", "regenerate"]);
  });

  it("offers copy alone on a row the runtime gave no actions", () => {
    expect(availableActionsFor(message({ id: "a", role: "assistant" }))).toEqual(["copy"]);
  });

  it("keeps copy only while a run is in flight", () => {
    const user = message({ id: "u", role: "user", actions: ["edit", "fork", "rewind"] });
    expect(availableActionsFor(user, { generating: true })).toEqual(["copy"]);
  });

  it("offers nothing on tool rows", () => {
    const tool = message({ id: "t", role: "tool", actions: ["fork"] });
    expect(availableActionsFor(tool)).toEqual([]);
  });
});

describe("the wire row", () => {
  it("keeps the runtime's actions and drops names it does not know", () => {
    const read = readChatMessage({
      id: "u",
      order: 1,
      role: "user",
      text: "hi",
      actions: ["edit", "teleport", "fork"]
    });
    expect(read?.actions).toEqual(["edit", "fork"]);
  });
});
