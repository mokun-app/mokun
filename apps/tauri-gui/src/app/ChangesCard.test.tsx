// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  addComment,
  beginComment,
  chatChanges,
  removeComment,
  reviewChanges,
  setCommentDraft
} from "../application/changes-review.js";
import { latestChanges } from "../application/latest-changes.js";
import { ChangesCard } from "./ChangesCard.js";
import type { AppCommands } from "./use-app-commands.js";

const answer = (id: string, order: number, path: string) => ({
  id,
  role: "assistant",
  text: "Done.",
  order,
  createdAt: order,
  audience: "user",
  turnPresentation: {
    turnId: id,
    steps: [],
    filesChanged: {
      files: [{ path, displayName: path, additions: 1, deletions: 0 }],
      totalAdditions: 1,
      totalDeletions: 0
    }
  }
});

const first = answer("a1", 1, "beans.md");
const second = answer("a2", 3, "clover.md");

const commands = {
  revertCheckpointFile: async () => true,
  undoneCheckpointFiles: async () => [],
  fetchMessageDetailsBody: async () => null
} as unknown as AppCommands;

function card(chat: string, messages: readonly unknown[]) {
  return (
    <ChangesCard
      mode="light"
      chat={chat}
      messages={messages}
      workspaceRoot="/Users/me/garden"
      commands={commands}
      openEditorFile={() => {}}
      onClose={() => {}}
    />
  );
}

function open(chat: string, messages: readonly unknown[], of: readonly unknown[]) {
  const review = latestChanges(of);
  if (!review) throw new Error("no changes to review");
  reviewChanges(chat, review);
  return render(card(chat, messages));
}

describe("ChangesCard", () => {
  it("moves on with the chat when it showed the newest changes", () => {
    const view = open("follow", [first], [first]);
    expect(screen.getByTitle("beans.md")).toBeDefined();
    view.rerender(card("follow", [first, second]));
    expect(screen.getByTitle("clover.md")).toBeDefined();
    expect(screen.queryByText("From an earlier answer")).toBeNull();
  });

  it("holds while a comment waits, says so, and moves on once it is gone", () => {
    const view = open("held", [first], [first]);
    const place = { path: "beans.md", line: 1, kind: "added" as const, code: "beans" };
    act(() => {
      beginComment("held", place);
      setCommentDraft("held", place, "Fewer");
      addComment("held", place);
    });
    view.rerender(card("held", [first, second]));
    expect(screen.getByTitle("beans.md")).toBeDefined();
    expect(screen.getByText("From an earlier answer")).toBeDefined();
    act(() => removeComment("held", chatChanges("held").comments[0]!.id));
    expect(screen.getByTitle("clover.md")).toBeDefined();
  });

  it("keeps an older answer the user opened until Show the latest", () => {
    open("older", [first, second], [first]);
    expect(screen.getByTitle("beans.md")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Show the latest" }));
    expect(screen.getByTitle("clover.md")).toBeDefined();
  });
});
