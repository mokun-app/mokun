// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { GitStripSlot, type GitStripPort } from "./GitStrip.js";

const snapshot = {
  root: "/repo",
  repoName: "mokun",
  branch: "main",
  additions: 1200,
  deletions: 4,
  changedFiles: 3,
  hasRemote: true,
  ahead: 0,
  ghAvailable: true,
  pullRequest: null
};

function port(reply: Awaited<ReturnType<GitStripPort["run"]>>): GitStripPort {
  return {
    run: vi.fn(async () => reply),
    openUrl: vi.fn(),
    setCare: vi.fn(async () => reply),
    commit: {
      files: async () => ({ files: [] }),
      hunks: async () => ({ hunks: [] }),
      draft: async () => null,
      commit: async () => ({ ok: true })
    }
  };
}

describe("GitStripSlot", () => {
  it("shows repo and branch, repeats no diff counts and runs the primary action", async () => {
    const fake = port({ ok: true });
    const onNotice = vi.fn();
    render(
      <GitStripSlot mode="light" value={snapshot} sessionId="s1" port={fake} onNotice={onNotice} />
    );
    expect(screen.getByText("mokun")).toBeTruthy();
    expect(screen.getByText("main")).toBeTruthy();
    expect(screen.queryByText("−4")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Create PR" }));
    await waitFor(() => expect(fake.run).toHaveBeenCalledWith("create_pr"));
    await waitFor(() => expect(onNotice).toHaveBeenLastCalledWith(null));
  });

  it("shows a conflict in front of passed checks, and no care another chat already gives", () => {
    const checks = { state: "passing", total: 1, passed: 1, failed: 0, pending: 0, failing: [] };
    const url = "https://github.com/o/r/pull/9";
    const pullRequest = { number: 9, url, title: "T", state: "open", branch: "main", checks };
    const bar = (extra: object, pr: object = {}) => (
      <GitStripSlot
        mode="light"
        value={{ ...snapshot, ...extra, pullRequest: { ...pullRequest, ...pr } }}
        sessionId="s1"
        port={port({ ok: true })}
        onNotice={vi.fn()}
      />
    );
    const { rerender } = render(bar({}));
    expect(screen.getByLabelText("Checks passing")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Look after it" })).toBeTruthy();
    rerender(bar({ careElsewhere: true }, { conflicted: true }));
    expect(screen.queryByLabelText("Checks passing")).toBeNull();
    expect(screen.getByLabelText("Conflicts with its base branch")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Look after it" })).toBeNull();
    expect(screen.getByTitle(/Another chat looks after it/)).toBeTruthy();
  });

  it("reports a refused action and opens an existing PR in the browser", async () => {
    const fake = port({ ok: false, reason: "nothing to commit" });
    const onNotice = vi.fn();
    const withPr = {
      ...snapshot,
      pullRequest: {
        number: 9,
        url: "https://github.com/o/r/pull/9",
        title: "T",
        state: "open",
        branch: "main",
        checks: { state: "failing", total: 1, passed: 0, failed: 1, pending: 0, failing: [] }
      }
    };
    render(
      <GitStripSlot mode="light" value={withPr} sessionId="s1" port={fake} onNotice={onNotice} />
    );
    expect(screen.getByLabelText("Checks failing")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open pull request #9" }));
    expect(fake.openUrl).toHaveBeenCalledWith("https://github.com/o/r/pull/9");
    fireEvent.click(screen.getByRole("button", { name: "Fix CI" }));
    await waitFor(() => expect(onNotice).toHaveBeenLastCalledWith("nothing to commit"));
  });

  it("merges the chat's worktree from the menu, after its dialog", async () => {
    const summary = { branch: "mokun/w", base: "main", commits: 2, files: 3, uncommitted: [] };
    const merge = vi.fn(async () => ({
      kind: "merged" as const,
      base: "main",
      worktreeRemoved: true
    }));
    const fake: GitStripPort = {
      ...port({ ok: true }),
      worktree: {
        running: false,
        merge: {
          load: async () => ({ ok: true, summary }),
          merge,
          draft: async () => null,
          combine: async () => null
        }
      }
    };
    render(
      <GitStripSlot mode="light" value={snapshot} sessionId="s1" port={fake} onNotice={() => {}} />
    );
    fireEvent.click(await screen.findByRole("button", { name: "More git actions" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Merge into main/ }));
    expect(merge).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: /^Merge/ }));
    await waitFor(() => expect(merge).toHaveBeenCalledWith("s1", undefined));
  });

  it("shows a commit before it happens, only for the folder it was opened in", async () => {
    const fake = port({ ok: true });
    const local = { ...snapshot, hasRemote: false, ghAvailable: false };
    const strip = (value: unknown) => (
      <GitStripSlot mode="light" value={value} port={fake} onNotice={() => {}} />
    );
    const { rerender } = render(strip(local));
    fireEvent.click(screen.getByRole("button", { name: "Commit" }));
    expect(await screen.findByText("There is nothing to commit.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Commit to main" })).toBeTruthy();
    expect(fake.run).not.toHaveBeenCalled();
    rerender(strip({ ...local, root: "/other" }));
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("renders nothing without a snapshot", () => {
    const { container } = render(
      <GitStripSlot
        mode="light"
        value={null}
        sessionId="s1"
        port={port({ ok: true })}
        onNotice={() => {}}
      />
    );
    expect(container.firstChild).toBeNull();
  });
});
