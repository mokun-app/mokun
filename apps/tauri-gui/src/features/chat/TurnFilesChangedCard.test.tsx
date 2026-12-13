// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TurnFilesChangedCard } from "./TurnFilesChangedCard.js";

const summary = {
  files: [
    { path: "src/a.ts", displayName: "a.ts", additions: 3, deletions: 1 },
    { path: "src/b.ts", displayName: "b.ts", additions: 1, deletions: 0 }
  ],
  totalAdditions: 4,
  totalDeletions: 1
};

describe("TurnFilesChangedCard", () => {
  it("opens review and undoes a single file via the checkpoint IPC", async () => {
    const revertFile = vi.fn().mockResolvedValue(true);
    const openInEditor = vi.fn();
    render(
      <TurnFilesChangedCard
        mode="light"
        summary={summary}
        checkpointRunId="run-1"
        actions={{
          revertFile,
          openInEditor,
          workspaceRoot: "/ws"
        }}
      />
    );

    expect(screen.getByText("2 files changed")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Review file changes" }));
    expect(screen.getByRole("dialog", { name: "Changes" })).toBeDefined();

    fireEvent.click(screen.getAllByRole("button", { name: "Open" })[0]!);
    expect(openInEditor).toHaveBeenCalledWith("src/a.ts");

    const undoButtons = screen.getAllByRole("button", { name: "Undo" });
    fireEvent.click(undoButtons[0]!);
    await waitFor(() => expect(revertFile).toHaveBeenCalledWith("run-1", "src/a.ts"));
    expect(screen.getByText("Undone")).toBeDefined();
    expect(screen.getByText("1 file changed · 1 undone")).toBeDefined();
  });

  it("hydrates deferred diffs when Review opens", async () => {
    const fetchMessageDetails = vi.fn().mockResolvedValue({
      diff: "@@ -1 +1 @@\n+hello"
    });
    render(
      <TurnFilesChangedCard
        mode="light"
        summary={summary}
        actions={{
          revertFile: vi.fn(),
          openInEditor: vi.fn(),
          workspaceRoot: "/ws",
          fetchMessageDetails
        }}
        hydrationSources={[{ messageId: "t1", toolName: "workspace_edit", pathHint: "src/a.ts" }]}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Review file changes" }));
    await waitFor(() => expect(fetchMessageDetails).toHaveBeenCalledWith("t1"));
    fireEvent.click(screen.getByRole("button", { name: /a\.ts/, expanded: false }));
    expect(await screen.findByLabelText("Diff")).toBeDefined();
    expect(screen.getByLabelText("Diff").textContent).toContain("+hello");
  });

  it("keeps files collapsed until expanded, lazily mounting the diff", async () => {
    const fetchMessageDetails = vi.fn().mockResolvedValue({ diff: "@@ -1 +1 @@\n+hello" });
    render(
      <TurnFilesChangedCard
        mode="light"
        summary={summary}
        actions={{
          revertFile: vi.fn(),
          openInEditor: vi.fn(),
          workspaceRoot: "/ws",
          fetchMessageDetails
        }}
        hydrationSources={[{ messageId: "t1", toolName: "workspace_edit", pathHint: "src/a.ts" }]}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Review file changes" }));
    const row = await screen.findByRole("button", { name: /a\.ts/, expanded: false });
    expect(screen.queryByLabelText("Diff")).toBeNull();
    fireEvent.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    expect((await screen.findByLabelText("Diff")).textContent).toContain("+hello");
    fireEvent.click(screen.getByRole("button", { name: "Expand all" }));
    expect(screen.getByRole("button", { name: "Collapse all" })).toBeDefined();
  });

  it("expands a lone file and closes from the header button", () => {
    render(
      <TurnFilesChangedCard
        mode="light"
        summary={{ files: [summary.files[0]!], totalAdditions: 3, totalDeletions: 1 }}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Review file changes" }));
    expect(screen.getByRole("button", { name: /a\.ts/, expanded: true })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows every file of one multi-file write its own diff, and both edits of one file", async () => {
    const section = (path: string, line: string): string =>
      `--- ${path}\n+++ ${path}\n@@ -1 +1 @@\n${line}`;
    const fetchMessageDetails = vi.fn(async (messageId: string) =>
      messageId === "failed"
        ? { text: "Error: no match" }
        : messageId === "both"
          ? {
              diff: `${section("src/a.ts", "+in a")}\n\n${section("src/b.ts", "+in b")}`,
              fileDiffs: [
                { path: "src/a.ts", diff: section("src/a.ts", "+in a") },
                { path: "src/b.ts", diff: section("src/b.ts", "+in b") }
              ]
            }
          : { diff: section("src/a.ts", "+again in a") }
    );
    render(
      <TurnFilesChangedCard
        mode="light"
        summary={summary}
        actions={{
          revertFile: vi.fn(),
          openInEditor: vi.fn(),
          workspaceRoot: "/ws",
          fetchMessageDetails
        }}
        hydrationSources={[
          { messageId: "failed", toolName: "workspace_replace", pathHint: "src/a.ts" },
          { messageId: "both", toolName: "workspace_replace", pathHint: "src/a.ts" },
          { messageId: "later", toolName: "workspace_replace", pathHint: "src/a.ts" }
        ]}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Review file changes" }));
    fireEvent.click(await screen.findByRole("button", { name: /a\.ts/, expanded: false }));
    fireEvent.click(await screen.findByRole("button", { name: /b\.ts/, expanded: false }));
    const diffs = await screen.findAllByLabelText("Diff");
    await waitFor(() => expect(screen.getAllByLabelText("Diff")).toHaveLength(2));
    expect(diffs).toHaveLength(2);
    const [forA, forB] = screen.getAllByLabelText("Diff").map((node) => node.textContent ?? "");
    expect(forA).toContain("+in a");
    expect(forA).toContain("+again in a");
    expect(forA).not.toContain("+in b");
    expect(forB).toContain("+in b");
    expect(forB).not.toContain("+in a");
  });
});
