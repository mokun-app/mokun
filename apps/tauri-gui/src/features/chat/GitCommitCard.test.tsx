// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { currentToast } from "../../application/toast-store.js";
import { GitCommitCard } from "./GitCommitCard.js";
import type { GitCommitFile, GitCommitPort } from "./use-git-commit.js";

const files: GitCommitFile[] = [
  { path: "src/color.ts", change: "modified", insertions: 4, deletions: 1, included: true },
  { path: "src/zoom.ts", change: "added", insertions: 20, deletions: 0, included: true },
  { path: ".env.local", change: "added", insertions: 2, deletions: 0, included: false }
];

function show(overrides: Partial<GitCommitPort> = {}) {
  const port = {
    files: vi.fn(async () => ({ files })),
    hunks: vi.fn(async () => ({ hunks: [] })),
    draft: vi.fn(async (): Promise<string | null> => "Blend colours between zoom levels"),
    commit: vi.fn(async () => ({ ok: true as const })),
    ...overrides
  };
  const onClose = vi.fn();
  render(<GitCommitCard mode="light" branch="main" port={port} onClose={onClose} />);
  return { port, onClose };
}

const field = (): HTMLElement => screen.getByRole("textbox", { name: "Commit message" });

describe("GitCommitCard", () => {
  it("writes a message for the included files and commits only what is ticked", async () => {
    const { port, onClose } = show();
    await screen.findByText("Message, written by Mokun");
    expect(port.draft).toHaveBeenCalledWith({ paths: ["src/color.ts", "src/zoom.ts"], parts: [] });
    expect(port.commit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: /zoom\.ts/ }));
    fireEvent.change(field(), { target: { value: "Blend colours" } });
    expect(screen.getByText("Message")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Commit 1 file" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(port.commit).toHaveBeenCalledWith(
      { paths: ["src/color.ts"], parts: [] },
      "Blend colours"
    );
    expect(currentToast()).toMatchObject({ text: "Committed: Blend colours", isError: false });
  });

  it("chooses all files at once, without the one that may hold credentials", async () => {
    const listed = files.map((file) =>
      file.path === ".env.local" ? { ...file, sensitive: true } : { ...file, included: false }
    );
    show({ files: async () => ({ files: listed }) });
    fireEvent.click(await screen.findByRole("checkbox", { name: "All files" }));
    expect(screen.getByRole("button", { name: "Commit 2 files" })).toBeDefined();
    fireEvent.click(screen.getByRole("checkbox", { name: "All files" }));
    expect(screen.getByRole("button", { name: "Commit 0 files" })).toBeDefined();
  });

  it("marks all files as partly chosen while some are left out", async () => {
    show();
    const all = await screen.findByRole<HTMLInputElement>("checkbox", { name: "All files" });
    expect([all.checked, all.indeterminate]).toEqual([false, true]);
    fireEvent.click(all);
    expect([all.checked, all.indeterminate]).toEqual([true, false]);
  });

  it("shows the size of a file whose lines are not counted", async () => {
    const page = { path: "out/report.html", change: "added", insertions: 0, deletions: 0 } as const;
    show({ files: async () => ({ files: [{ ...page, included: true, bytes: 4_812_000 }] }) });
    expect(await screen.findByText("4.8 MB")).toBeDefined();
  });

  it("says how many files stay out while some do", async () => {
    show();
    expect(await screen.findByText("1 not included")).toBeDefined();
    fireEvent.click(screen.getByRole("checkbox", { name: /\.env\.local/ }));
    expect(screen.queryByText(/not included/)).toBeNull();
  });

  it("keeps what the user types while the message is being written", async () => {
    let finish: (text: string) => void = () => {};
    show({ draft: () => new Promise((resolve) => (finish = resolve)) });
    await screen.findByRole("checkbox", { name: /color\.ts/ });
    fireEvent.change(field(), { target: { value: "Mine" } });
    finish("Written");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Commit 2 files" })).toHaveProperty(
        "disabled",
        false
      )
    );
    expect(field()).toHaveProperty("value", "Mine");
  });

  it("writes again for the files chosen while the message was being written", async () => {
    const finish: Array<(text: string) => void> = [];
    const draft = vi.fn(() => new Promise<string>((resolve) => finish.push(resolve)));
    show({ draft });
    fireEvent.click(await screen.findByRole("checkbox", { name: /color\.ts/ }));
    finish[0]!("For both files");
    await waitFor(() => expect(draft).toHaveBeenCalledTimes(2));
    finish[1]!("For one file");
    await waitFor(() => expect(field()).toHaveProperty("value", "For one file"));
  });

  it("writes Mokun's message again for other files, and leaves the user's alone", async () => {
    const { port } = show();
    await screen.findByText("Message, written by Mokun");
    fireEvent.click(screen.getByRole("checkbox", { name: /zoom\.ts/ }));
    await waitFor(() => expect(port.draft).toHaveBeenCalledTimes(2), { timeout: 2000 });
    expect(port.draft).toHaveBeenLastCalledWith({ paths: ["src/color.ts"], parts: [] });
    await screen.findByText("Message, written by Mokun");
    fireEvent.change(field(), { target: { value: "Mine" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /zoom\.ts/ }));
    await new Promise((resolve) => setTimeout(resolve, 900));
    expect(port.draft).toHaveBeenCalledTimes(2);
  });

  it("leaves the field to the user when no message could be written", async () => {
    show({ draft: async () => null });
    expect(await screen.findByText(/could not write a message/)).toBeDefined();
    expect(screen.getByRole("button", { name: "Commit 2 files" })).toHaveProperty("disabled", true);
  });

  it("stays open with what to do when git knows no author", async () => {
    const { onClose } = show({
      commit: async () => ({ ok: false, reason: "exit 128", identityMissing: true })
    });
    await screen.findByText("Message, written by Mokun");
    fireEvent.click(screen.getByRole("button", { name: "Commit 2 files" }));
    expect(await screen.findByText(/Set user\.name and user\.email/)).toBeDefined();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("names what a merge still waits for", async () => {
    let unfinishedMerge = { conflicts: ["src/tide.ts"], leftOut: ["README.md"] };
    show({ commit: async () => ({ ok: false, reason: "exit 128", unfinishedMerge }) });
    await screen.findByText("Message, written by Mokun");
    fireEvent.click(screen.getByRole("button", { name: "Commit 2 files" }));
    expect(await screen.findByText(/Both versions are still in src\/tide\.ts/)).toBeDefined();
    unfinishedMerge = { conflicts: [], leftOut: ["README.md"] };
    fireEvent.click(screen.getByRole("button", { name: "Commit 2 files" }));
    expect(await screen.findByText(/Still to be selected: README\.md/)).toBeDefined();
  });

  it("says why the files could not be read", async () => {
    show({ files: async () => ({ reason: "not a git repository" }) });
    expect(await screen.findByText("not a git repository")).toBeDefined();
  });

  describe("with a file in pieces", () => {
    const shared: GitCommitFile = {
      path: "src/tide.ts",
      change: "modified",
      insertions: 2,
      deletions: 2,
      included: false,
      otherChanges: true,
      divisible: true,
      chatHunks: ["h2"]
    };
    const hunks = [
      { id: "h1", text: "@@ -2 +2 @@\n-two\n+TWO", otherChanges: true },
      { id: "h2", text: "@@ -28 +28 @@\n-end\n+END" }
    ];
    const fileBox = (): HTMLInputElement => screen.getByRole("checkbox", { name: /tide\.ts/ });
    const place = (n: number): HTMLInputElement =>
      screen.getByRole("checkbox", { name: `Take place ${n}` });
    const showShared = async () => {
      const shown = show({
        files: async () => ({ files: [shared] }),
        hunks: vi.fn(async () => ({ hunks }))
      });
      await screen.findByText("Message, written by Mokun");
      return shown;
    };

    it("starts with the chat's own places and takes only those", async () => {
      const { port } = await showShared();
      const own = { paths: ["src/tide.ts"], parts: [{ path: "src/tide.ts", hunks: ["h2"] }] };
      expect(fileBox().indeterminate).toBe(true);
      expect(port.draft).toHaveBeenCalledWith(own);
      fireEvent.click(screen.getByRole("button", { name: /Show the places/ }));
      expect((await screen.findAllByRole("checkbox", { name: /Take place/ })).length).toBe(2);
      expect([place(1).checked, place(2).checked]).toEqual([false, true]);
      fireEvent.click(screen.getByRole("button", { name: "Commit 1 file" }));
      await waitFor(() => expect(port.commit).toHaveBeenCalledWith(own, expect.any(String)));
    });

    it("is whole with every place ticked and left out with none", async () => {
      await showShared();
      fireEvent.click(screen.getByRole("button", { name: /Show the places/ }));
      fireEvent.click(await screen.findByRole("checkbox", { name: "Take place 1" }));
      expect([fileBox().checked, fileBox().indeterminate]).toEqual([true, false]);
      fireEvent.click(place(1));
      fireEvent.click(place(2));
      expect([fileBox().checked, fileBox().indeterminate]).toEqual([false, false]);
      expect(screen.getByRole("button", { name: "Commit 0 files" })).toBeDefined();
    });
  });
});
