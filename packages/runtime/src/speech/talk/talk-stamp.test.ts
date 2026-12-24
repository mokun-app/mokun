import { describe, expect, it } from "vitest";
import type { StoreMessage } from "../../agent/store/agent-store-types.js";
import { stampTalkMessages } from "./talk-stamp.js";

function message(
  id: string,
  role: StoreMessage["role"],
  createdAt: number,
  extra = {}
): StoreMessage {
  return { id, order: 0, role, text: id, createdAt, ...extra };
}

describe("stampTalkMessages", () => {
  const messages = [
    message("before", "user", 100),
    message("u1", "user", 1_000),
    message("tool", "tool", 1_010),
    message("a1", "assistant", 1_020),
    message("ctl", "assistant", 1_030, { audience: "control" })
  ];

  it("stamps user and assistant messages made since the session began", () => {
    const next = stampTalkMessages(messages, 1_000);
    expect(next.filter((m) => m.talk).map((m) => m.id)).toEqual(["u1", "a1"]);
    expect(next.find((m) => m.id === "u1")?.talk).toEqual({ startedAt: 1_000 });
  });

  it("returns the same list when everything is already stamped", () => {
    const once = stampTalkMessages(messages, 1_000);
    expect(stampTalkMessages(once, 1_000)).toBe(once);
  });

  it("keeps a message another session stamped", () => {
    const other = [message("u2", "user", 2_000, { talk: { startedAt: 1_500 } })];
    expect(stampTalkMessages(other, 1_000)).toBe(other);
  });
});
