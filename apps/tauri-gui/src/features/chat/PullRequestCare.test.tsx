// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { GitStripSlot, type GitStripPort } from "./GitStrip.js";

const strip = {
  root: "/repo",
  repoName: "tiles",
  branch: "clamp-zoom",
  additions: 3,
  deletions: 1,
  changedFiles: 0,
  hasRemote: true,
  ahead: 0,
  ghAvailable: true,
  pullRequest: {
    number: 42,
    url: "https://github.com/o/tiles/pull/42",
    title: "Clamp the zoom",
    state: "open",
    branch: "clamp-zoom",
    checks: { state: "failing", total: 1, passed: 0, failed: 1, pending: 0, failing: [] }
  }
};

const care = {
  number: 42,
  fixChecks: true,
  answerComments: true,
  pushWithoutAsking: false,
  stuckChecks: [] as string[]
};

function port(reply: Awaited<ReturnType<GitStripPort["setCare"]>> = { ok: true }): GitStripPort {
  return {
    run: vi.fn(async () => ({ ok: true as const })),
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

function show(value: unknown, fake: GitStripPort, onNotice = vi.fn()): void {
  render(<GitStripSlot mode="light" value={value} port={fake} onNotice={onNotice} />);
}

describe("looking after a pull request", () => {
  it("starts with the chosen options and keeps Fix CI", async () => {
    const fake = port();
    show(strip, fake);
    expect(screen.getByRole("button", { name: "Fix CI" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Look after it" }));
    expect(screen.getByRole("dialog", { name: "Look after #42" })).toBeTruthy();
    fireEvent.click(screen.getByRole("switch", { name: "Push without asking" }));
    expect(fake.setCare).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(fake.setCare).toHaveBeenCalledWith({
      fixChecks: true,
      answerComments: true,
      pushWithoutAsking: true
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("closes on Escape and hands the focus back", () => {
    show(strip, port());
    const trigger = screen.getByRole("button", { name: "Look after it" });
    trigger.focus();
    fireEvent.click(trigger);
    expect(document.activeElement).toBe(screen.getByRole("switch", { name: "Fix failing checks" }));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("sends a toggle at once while on, and null to stop", async () => {
    const fake = port();
    show({ ...strip, care }, fake);
    fireEvent.click(screen.getByRole("button", { name: "Looking after it" }));
    fireEvent.click(screen.getByRole("switch", { name: "Work on review comments" }));
    expect(fake.setCare).toHaveBeenLastCalledWith({
      fixChecks: true,
      answerComments: false,
      pushWithoutAsking: false
    });
    const stop = screen.getByRole("button", { name: "Stop looking after it" });
    await waitFor(() => expect((stop as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(stop);
    expect(fake.setCare).toHaveBeenLastCalledWith(null);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("reports a refusal and stays open", async () => {
    const onNotice = vi.fn();
    show(strip, port({ ok: false, reason: "gh is signed out" }), onNotice);
    fireEvent.click(screen.getByRole("button", { name: "Look after it" }));
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    await waitFor(() => expect(onNotice).toHaveBeenLastCalledWith("gh is signed out"));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("names the checks that failed again", () => {
    show({ ...strip, care: { ...care, stuckChecks: ["unit"] } }, port());
    const button = screen.getByRole("button", { name: "Looking after it" });
    expect(button.title).toBe("Failed again after a fix: unit");
  });

  it("is not offered for a merged pull request nobody looks after", () => {
    show({ ...strip, pullRequest: { ...strip.pullRequest, state: "merged" } }, port());
    expect(screen.queryByRole("button", { name: "Look after it" })).toBeNull();
  });
});
