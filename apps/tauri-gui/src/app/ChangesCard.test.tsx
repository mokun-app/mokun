// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  addComment,
  beginComment,
  chatChanges,
  removeComment,
  showUncommittedFile,
  reviewChanges,
  setCommentDraft
} from "../application/changes-review.js";
import { latestChanges } from "../application/latest-changes.js";
import { ChangesCard } from "./ChangesCard.js";
import { changesStub, uncommittedFiles } from "../features/chat/uncommitted-test-fixtures.js";
import type { WorkspaceChanges } from "../application/inspector-store.js";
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
  undoneCheckpointFiles: async () => ({ paths: [], discarded: [], stashed: [] }),
  fetchMessageDetailsBody: async () => null,
  gitHistory: {
    page: async () => null,
    commit: async () => null,
    undo: async () => ({ made: "" })
  }
} as unknown as AppCommands;

function card(chat: string, messages: readonly unknown[], uncommitted?: WorkspaceChanges) {
  return (
    <ChangesCard
      mode="light"
      chat={chat}
      messages={messages}
      stream={{ workspaceRoot: "/Users/me/garden", workingFolder: null } as never}
      commands={commands}
      fileChangePreview={async () => ({ kind: "error", message: "" })}
      openEditorFile={() => {}}
      uncommitted={uncommitted}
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

  it("switches between the newest answer and everything uncommitted", () => {
    const changes = changesStub({ files: uncommittedFiles() });
    showUncommittedFile("switch", "src/a.ts");
    render(card("switch", [first, second], changes));
    expect(changes.follow).toHaveBeenCalled();
    expect(screen.getByText("2 changed files")).toBeDefined();
    fireEvent.click(screen.getByRole("radio", { name: "Last answer" }));
    expect(screen.getByTitle("clover.md")).toBeDefined();
    expect(screen.queryByTitle("src/a.ts")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Uncommitted" }));
    expect(screen.getByTitle("src/a.ts")).toBeDefined();
  });

  it("says the chat has changed nothing yet", () => {
    showUncommittedFile("quiet", "src/a.ts");
    render(card("quiet", [], changesStub({ files: uncommittedFiles() })));
    fireEvent.click(screen.getByRole("radio", { name: "Last answer" }));
    expect(screen.getByText("No changes in this chat yet")).toBeDefined();
  });

  it("has no switch without a code project's files", () => {
    open("chat-only", [first], [first]);
    expect(screen.queryByRole("radiogroup", { name: "Changes" })).toBeNull();
  });

  it("unfolds the asked-for file again and brings it into view", async () => {
    const scrolled: string[] = [];
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      scrolled.push(this.dataset.path ?? "");
    };
    showUncommittedFile("focus", "new.md");
    render(card("focus", [], changesStub({ files: uncommittedFiles() })));
    await waitFor(() => expect(scrolled).toEqual(["new.md"]));
    fireEvent.click(screen.getByTitle("new.md"));
    expect(screen.queryByText("hello")).toBeNull();
    act(() => showUncommittedFile("focus", "new.md"));
    expect(screen.getByText("hello")).toBeDefined();
    await waitFor(() => expect(scrolled).toEqual(["new.md", "new.md"]));
  });

  it("keeps a comment on an uncommitted line with the chat's review comments", () => {
    showUncommittedFile("remarks", "src/a.ts");
    render(card("remarks", [], changesStub({ files: uncommittedFiles() })));
    // The removed and the added line share the number; the second is the new one.
    fireEvent.click(screen.getAllByRole("button", { name: "Comment on line 2" })[1]!);
    const field = screen.getByRole("textbox", { name: "Comment on line 2" });
    fireEvent.change(field, { target: { value: "Spell it out" } });
    fireEvent.click(screen.getByRole("button", { name: "Add comment" }));
    expect(chatChanges("remarks").comments.map((comment) => comment.place.path)).toEqual([
      "src/a.ts"
    ]);
  });
});
