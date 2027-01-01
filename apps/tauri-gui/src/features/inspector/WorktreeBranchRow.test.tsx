// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MergeOutcome, WorktreeSummary } from "../../domain/session-worktree.js";
import { WorktreeBranchRow, type WorktreeBranchPort } from "./WorktreeBranchRow.js";

afterEach(cleanup);

const SUMMARY: WorktreeSummary = {
  branch: "mokun/w",
  base: "main",
  commits: 2,
  files: 3,
  uncommitted: []
};

function port(over: Partial<WorktreeBranchPort> = {}, summary: Partial<WorktreeSummary> = {}) {
  return {
    load: vi.fn(async () => ({ ok: true as const, summary: { ...SUMMARY, ...summary } })),
    merge: vi.fn(async (): Promise<MergeOutcome> => ({
      kind: "merged",
      base: "main",
      worktreeRemoved: true
    })),
    draft: vi.fn(async () => "Add the greeting"),
    combine: vi.fn(async () => null),
    discard: vi.fn(),
    sessionOf: () => undefined,
    ...over
  };
}

function row(p = port(), props: { worktree?: boolean; branch?: string | null } = {}) {
  render(
    <WorktreeBranchRow
      mode="light"
      sessionId="s"
      branch={props.branch === undefined ? "mokun/w" : props.branch}
      worktree={props.worktree ?? true}
      running={false}
      port={p}
    />
  );
  return p;
}

async function openMerge(): Promise<void> {
  fireEvent.click(screen.getByRole("button", { name: "mokun/w" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: /Merge into main/ }));
}

describe("WorktreeBranchRow", () => {
  it("shows only the name in the project folder, and nothing outside a repository", () => {
    row(port(), { worktree: false, branch: "main" });
    expect(screen.getByText("main")).toBeDefined();
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
    row(port(), { worktree: false, branch: null });
    expect(screen.queryByText("main")).toBeNull();
  });

  it("opens a menu with what a merge would bring", async () => {
    row();
    const button = screen.getByRole("button", { name: "mokun/w" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(button);
    expect(await screen.findByText("3 files, 2 commits")).toBeDefined();
    expect(button.getAttribute("aria-expanded")).toBe("true");
  });

  it("disables the merge when there is nothing to bring over", async () => {
    row(port({}, { commits: 0, files: 0 }));
    fireEvent.click(screen.getByRole("button", { name: "mokun/w" }));
    const item = await screen.findByRole("menuitem", { name: /Merge into main/ });
    expect(item.hasAttribute("disabled") || item.getAttribute("aria-disabled") === "true").toBe(
      true
    );
    expect(screen.getByText("Nothing to merge yet")).toBeDefined();
  });

  it("merges a committed branch without a message", async () => {
    const p = row();
    await openMerge();
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Merge" }));
    await waitFor(() => expect(p.merge).toHaveBeenCalledWith("s", undefined));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(p.draft).not.toHaveBeenCalled();
  });

  it("commits what is left with the written message", async () => {
    const p = row(port({}, { uncommitted: ["a.ts"] }));
    await openMerge();
    await waitFor(() =>
      expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("Add the greeting")
    );
    expect(screen.getByText("1 file is not committed yet. Commit it as")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Commit and merge" }));
    await waitFor(() => expect(p.merge).toHaveBeenCalledWith("s", "Add the greeting"));
  });

  it("keeps what was typed while the message was being written", async () => {
    let answer: (text: string) => void = () => {};
    const draft = vi.fn(() => new Promise<string>((resolve) => (answer = resolve)));
    row(port({ draft }, { uncommitted: ["a.ts"] }));
    await openMerge();
    const field = screen.getByRole("textbox") as HTMLTextAreaElement;
    fireEvent.change(field, { target: { value: "My own words" } });
    answer("Theirs");
    await waitFor(() => expect(draft).toHaveBeenCalled());
    await Promise.resolve();
    expect(field.value).toBe("My own words");
  });

  it("still has what was typed when the dialog is opened again", async () => {
    const p = row(port({}, { uncommitted: ["a.ts"] }));
    await openMerge();
    await waitFor(() =>
      expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("Add the greeting")
    );
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "My own words" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await openMerge();
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("My own words");
    expect(p.draft).toHaveBeenCalledTimes(1);
  });

  it("turns into the conflict state and asks the chat to combine", async () => {
    const merge = vi.fn(async (): Promise<MergeOutcome> => ({
      kind: "refused",
      code: "conflict",
      message: "conflict",
      files: ["src/greet.ts"]
    }));
    const p = row(port({ merge }));
    await openMerge();
    fireEvent.click(screen.getByRole("button", { name: "Merge" }));
    expect(
      await screen.findByRole("dialog", { name: "src/greet.ts was changed on both sides" })
    ).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Combine in the chat" }));
    await waitFor(() =>
      expect(p.combine).toHaveBeenCalledWith(expect.stringContaining("src/greet.ts"))
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("names the project's own changes that stand in the way", async () => {
    const merge = vi.fn(async (): Promise<MergeOutcome> => ({
      kind: "refused",
      code: "project_changes",
      message: "dirty",
      files: ["readme.md"]
    }));
    row(port({ merge }));
    await openMerge();
    fireEvent.click(screen.getByRole("button", { name: "Merge" }));
    expect((await screen.findByRole("alert")).textContent).toContain("readme.md");
  });

  it("starts the existing discard confirm", async () => {
    row();
    fireEvent.click(screen.getByRole("button", { name: "mokun/w" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Discard worktree/ }));
    expect(
      screen.getByRole("alertdialog", { name: "Discard this chat's worktree?" })
    ).toBeDefined();
  });
});
