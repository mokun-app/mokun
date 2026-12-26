import { describe, expect, it } from "vitest";
import type { StoreMessage } from "../../contracts/store-message.js";
import { messageActionsById, withMessageActions } from "./message-actions.js";

function row(partial: Partial<StoreMessage> & Pick<StoreMessage, "id" | "role">): StoreMessage {
  return { order: 0, text: "hello", createdAt: 0, ...partial };
}

const transcript: StoreMessage[] = [
  row({ id: "u1", role: "user", checkpointRunId: "run-1" }),
  row({ id: "a1", role: "assistant" }),
  row({ id: "t1", role: "tool", text: "ok" }),
  row({ id: "u2", role: "user", checkpointRunId: "run-2" }),
  row({ id: "a2", role: "assistant" })
];

const chat = { surface: "chat", incognito: false } as const;
const code = { surface: "code", incognito: false } as const;

describe("messageActionsById", () => {
  it("chat: regenerate on the latest answer, fork on older ones, edit and fork on user rows", () => {
    const actions = messageActionsById(transcript, chat);
    expect(actions.get("a2")).toEqual(["regenerate"]);
    expect(actions.get("a1")).toEqual(["fork"]);
    expect(actions.get("u1")).toEqual(["edit", "fork"]);
    expect(actions.has("t1")).toBe(false);
  });

  it("code: rewind on user rows with a checkpoint, fork instead of regenerate on answers", () => {
    const actions = messageActionsById(transcript, code);
    expect(actions.get("u2")).toEqual(["edit", "fork", "rewind"]);
    expect(actions.get("a2")).toEqual(["fork"]);
    expect(actions.get("a1")).toEqual(["fork"]);
  });

  it("offers no rewind without a checkpoint run", () => {
    const actions = messageActionsById([row({ id: "u", role: "user" })], code);
    expect(actions.get("u")).toEqual(["edit", "fork"]);
  });

  it("incognito never forks", () => {
    const actions = messageActionsById(transcript, { surface: "chat", incognito: true });
    expect(actions.get("u1")).toEqual(["edit"]);
    expect(actions.has("a1")).toBe(false);
    expect(actions.get("a2")).toEqual(["regenerate"]);
  });

  it("an answer with no user message before it offers nothing", () => {
    const actions = messageActionsById([row({ id: "a", role: "assistant" })], chat);
    expect(actions.size).toBe(0);
  });

  it("an attachment-only user message offers neither edit nor fork, but can be regenerated", () => {
    const actions = messageActionsById(
      [
        row({ id: "u", role: "user", text: "  ", attachmentPaths: ["/tmp/a.png"] }),
        row({ id: "a", role: "assistant" })
      ],
      chat
    );
    expect(actions.has("u")).toBe(false);
    expect(actions.get("a")).toEqual(["regenerate"]);
  });

  it("an empty user message cannot be regenerated; its answer forks instead", () => {
    const actions = messageActionsById(
      [row({ id: "u", role: "user", text: "" }), row({ id: "a", role: "assistant" })],
      chat
    );
    expect(actions.get("a")).toEqual(["fork"]);
  });

  it("ignores control rows when finding the latest answer", () => {
    const actions = messageActionsById(
      [...transcript, row({ id: "c", role: "assistant", audience: "control" })],
      chat
    );
    expect(actions.get("a2")).toEqual(["regenerate"]);
    expect(actions.has("c")).toBe(false);
  });

  it("a page of older rows has no latest answer and trusts rows before it", () => {
    const page = [row({ id: "a", role: "assistant" }), row({ id: "u", role: "user" })];
    const actions = messageActionsById(page, { ...chat, earlierRows: true, laterRows: true });
    expect(actions.get("a")).toEqual(["fork"]);
    expect(messageActionsById(page.slice(0, 1), { ...chat, laterRows: true }).size).toBe(0);
  });
});

describe("withMessageActions", () => {
  it("sets the list on the row and keeps identity while it is unchanged", () => {
    const first = withMessageActions(transcript, messageActionsById(transcript, chat));
    expect(first[0]!.actions).toEqual(["edit", "fork"]);
    expect(first[2]).toBe(transcript[2]);
    const again = withMessageActions(transcript, messageActionsById(transcript, chat));
    expect(again[0]).toBe(first[0]);
    expect(again[4]).toBe(first[4]);
  });

  it("replaces only the rows whose list changed", () => {
    const first = withMessageActions(transcript, messageActionsById(transcript, chat));
    const next = withMessageActions(transcript, messageActionsById(transcript, code));
    expect(next[3]).not.toBe(first[3]);
    expect(next[1]).toBe(first[1]);
  });
});
