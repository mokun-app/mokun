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
    expect(port.draft).toHaveBeenCalledWith(["src/color.ts", "src/zoom.ts"]);
    expect(port.commit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: /zoom\.ts/ }));
    fireEvent.change(field(), { target: { value: "Blend colours" } });
    expect(screen.getByText("Message")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Commit 1 file" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(port.commit).toHaveBeenCalledWith(["src/color.ts"], "Blend colours");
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

  it("says why the files could not be read", async () => {
    show({ files: async () => ({ reason: "not a git repository" }) });
    expect(await screen.findByText("not a git repository")).toBeDefined();
  });
});
