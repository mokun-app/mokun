// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { chatChanges, type ChangesReview } from "../../application/changes-review.js";
import { ChangesReviewPanel } from "./ChangesReviewPanel.js";
import type { ChangesReviewActions } from "./use-changes-review.js";

const files = [
  { path: "src/a.ts", displayName: "a.ts", additions: 1, deletions: 1 },
  { path: "src/b.ts", displayName: "b.ts", additions: 1, deletions: 0 }
];
const DIFF_A = "--- src/a.ts\n+++ src/a.ts\n@@ -1,2 +1,2 @@\n const kept = 1;\n-old();\n+fresh();";

let runs = 0;

function show(review: Partial<ChangesReview> = {}, actions: Partial<ChangesReviewActions> = {}) {
  const onClose = vi.fn();
  const chat = `chat-${++runs}`;
  render(
    <ChangesReviewPanel
      mode="light"
      chat={chat}
      review={{
        id: runs,
        files,
        checkpointRunId: `run-${runs}`,
        hydrationSources: [{ messageId: "t1", toolName: "workspace_edit", pathHint: "src/a.ts" }],
        focus: null,
        ...review
      }}
      actions={{
        revertFile: async () => true,
        undoneFiles: async () => ({ paths: [], discarded: [], stashed: [] }),
        openInEditor: vi.fn(),
        workspaceRoot: "/ws",
        fetchMessageDetails: async () => ({ diff: DIFF_A }),
        runDiff: async () => null,
        ...actions
      }}
      onClose={onClose}
    />
  );
  return { chat, runId: `run-${runs}`, onClose };
}

describe("ChangesReviewPanel", () => {
  it("shows what the run did to a file, and the steps' own diff only where that is not known", async () => {
    const runDiff = vi.fn(async (_run: string, path: string) =>
      path === "src/b.ts" ? "--- b.ts\n+++ b.ts\n@@ -1 +1 @@\n+changed by a command" : null
    );
    const { runId } = show({}, { runDiff });
    expect(await screen.findByText("changed by a command")).toBeTruthy();
    expect(runDiff.mock.calls).toEqual([
      [runId, "src/a.ts"],
      [runId, "src/b.ts"]
    ]);
    expect(screen.getByRole("region", { name: "a.ts" }).textContent).not.toContain("by a command");
  });

  it("undoes a file and brings it back from the same place", async () => {
    const revertFile = vi.fn().mockResolvedValue(true);
    const { runId } = show({}, { revertFile });
    fireEvent.click(screen.getAllByRole("button", { name: "Undo" })[0]!);
    fireEvent.click(await screen.findByRole("button", { name: "Redo" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Redo" })).toBeNull());
    expect(revertFile.mock.calls).toEqual([
      [runId, "src/a.ts", false],
      [runId, "src/a.ts", true]
    ]);
  });

  it("offers Redo for what the runtime still knows as undone", async () => {
    show({}, { undoneFiles: async () => ({ paths: ["src/b.ts"], discarded: [], stashed: [] }) });
    expect(await screen.findByRole("button", { name: "Redo" })).toBeDefined();
    expect(screen.getByText("Undone")).toBeDefined();
  });

  it("says of a change on the stash that it is stashed, not undone", async () => {
    const stashed = ["src/b.ts"];
    show({}, { undoneFiles: async () => ({ paths: [], discarded: stashed, stashed }) });
    expect(await screen.findByText("Stashed")).toBeDefined();
    expect(screen.queryByText("Undone")).toBeNull();
  });

  it("calls a discarded file undone and offers nothing it cannot do", async () => {
    show({}, { undoneFiles: async () => ({ paths: [], discarded: ["src/b.ts"], stashed: [] }) });
    expect(await screen.findByText("Undone")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Redo" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Undo" })).toHaveLength(1);
  });

  it("keeps the row as it is when the user kept the file, and says a refusal", async () => {
    const revertFile = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(false);
    show({}, { revertFile });
    fireEvent.click(screen.getAllByRole("button", { name: "Undo" })[0]!);
    await waitFor(() => expect(revertFile).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).toBeNull();
    await waitFor(() =>
      expect(screen.getAllByRole("button", { name: "Undo" })[0]).toHaveProperty("disabled", false)
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Undo" })[0]!);
    expect((await screen.findByRole("alert")).textContent).toContain("a.ts");
    expect(screen.queryByRole("button", { name: "Redo" })).toBeNull();
  });

  it("takes a comment on a line and shows it there", async () => {
    const { chat } = show();
    const line = (await screen.findByText("fresh();")).parentElement as HTMLElement;
    fireEvent.click(within(line).getByRole("button", { name: "Comment on line 2" }));
    const field = screen.getByRole("textbox", { name: "Comment on line 2" });
    expect(screen.getByRole("button", { name: "Add comment" })).toHaveProperty("disabled", true);
    fireEvent.change(field, { target: { value: "Name it after what it does" } });
    fireEvent.click(screen.getByRole("button", { name: "Add comment" }));
    expect(screen.getByText("Name it after what it does")).toBeDefined();
    expect(chatChanges(chat).comments.map(({ place, text }) => ({ place, text }))).toEqual([
      {
        place: { path: "src/a.ts", line: 2, kind: "added", code: "fresh();" },
        text: "Name it after what it does"
      }
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Remove comment" }));
    expect(chatChanges(chat).comments).toEqual([]);
  });

  it("opens a file in the editor and closes from its header", () => {
    const openInEditor = vi.fn();
    const { onClose } = show({}, { openInEditor });
    fireEvent.click(screen.getAllByRole("button", { name: "Open" })[1]!);
    expect(openInEditor).toHaveBeenCalledWith("src/b.ts");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("gives every file of a multi-file write its own diff, and both edits of one file", async () => {
    const section = (path: string, line: string): string =>
      `--- ${path}\n+++ ${path}\n@@ -1 +1 @@\n+${line}`;
    show(
      {
        hydrationSources: ["failed", "both", "later"].map((messageId) => ({
          messageId,
          toolName: "workspace_replace",
          pathHint: "src/a.ts"
        }))
      },
      {
        fetchMessageDetails: async (messageId) =>
          messageId === "failed"
            ? { text: "Error: no match" }
            : messageId === "both"
              ? {
                  diff: `${section("src/a.ts", "in a")}\n\n${section("src/b.ts", "in b")}`,
                  fileDiffs: [
                    { path: "src/a.ts", diff: section("src/a.ts", "in a") },
                    { path: "src/b.ts", diff: section("src/b.ts", "in b") }
                  ]
                }
              : { diff: section("src/a.ts", "again in a") }
      }
    );
    await screen.findByText("in b");
    const [forA, forB] = ["a.ts", "b.ts"].map(
      (name) => screen.getByRole("region", { name }).textContent ?? ""
    );
    expect(forA).toContain("in a");
    expect(forA).toContain("again in a");
    expect(forA).not.toContain("in b");
    expect(forB).toContain("in b");
    expect(forB).not.toContain("in a");
  });
});
