// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { GitHistoryPort, HistoryCommit } from "../../application/git-history.js";
import { CommitHistory } from "./CommitHistory.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const commit = (id: string, title: string, unpushed = false): HistoryCommit => ({
  id: `${id}0000000`,
  shortId: id,
  title,
  author: "Mira Lund",
  time: Date.now() - 120_000,
  unpushed
});
const commits = [commit("c3", "Name the layer", true), commit("b2", "Read a folder")];

function show(port: Partial<GitHistoryPort> = {}) {
  const onAttach = vi.fn();
  const page = vi.fn(async (query: string) => ({
    repo: true,
    more: false,
    commits: commits.filter((entry) => entry.title.toLowerCase().includes(query))
  }));
  render(
    <CommitHistory
      mode="light"
      onAttach={onAttach}
      port={{
        page,
        commit: async () => ({
          body: "Because it was unclear.",
          about: "Commit c3",
          files: [
            {
              path: "src/a.ts",
              patch: "diff --git a/src/a.ts b/src/a.ts\n@@ -1 +1 @@\n-old();\n+fresh();\n",
              insertions: 1,
              deletions: 1,
              tooLarge: false
            },
            { path: "big.txt", patch: "", insertions: 9, deletions: 0, tooLarge: true }
          ]
        }),
        undo: async () => ({ made: "d40000000" }),
        ...port
      }}
    />
  );
  return { onAttach, page };
}

describe("CommitHistory", () => {
  it("groups what is not pushed yet and opens a commit with its lines", async () => {
    show();
    const waiting = await screen.findByRole("region", { name: "Not pushed yet" });
    expect(within(waiting).getAllByRole("button")).toHaveLength(1);
    fireEvent.click(within(waiting).getByRole("button"));
    expect(await screen.findByText("Because it was unclear.")).toBeDefined();
    expect(screen.getByText("fresh();")).toBeDefined();
    expect(screen.getByText("Too large to show here.")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "All commits" }));
    expect(screen.getByRole("searchbox")).toBeDefined();
  });

  it("searches on the runtime's side and says when nothing matches", async () => {
    const { page } = show();
    fireEvent.change(await screen.findByRole("searchbox"), { target: { value: "folder" } });
    await waitFor(() => expect(screen.queryByText("Name the layer")).toBeNull());
    expect(page).toHaveBeenLastCalledWith("folder", 0);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } });
    expect(await screen.findByText("No commit matches")).toBeDefined();
  });

  it("attaches the commit to the next message", async () => {
    const { onAttach } = show();
    fireEvent.click(await screen.findByText("Name the layer"));
    const ask = screen.getByRole<HTMLButtonElement>("button", { name: "Ask about this" });
    await waitFor(() => expect(ask.disabled).toBe(false));
    fireEvent.click(ask);
    const file = onAttach.mock.calls[0]![0] as File;
    expect(file.name).toBe("Commit c3.txt");
  });

  it("asks before an undo and says why one did not happen", async () => {
    const undo = vi.fn(async () => ({ reason: "conflict", files: ["src/a.ts"] }));
    show({ undo });
    fireEvent.click(await screen.findByText("Name the layer"));
    fireEvent.click(screen.getByRole("button", { name: "Undo in a new commit" }));
    expect(undo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Undo commit" }));
    expect((await screen.findByRole("alert")).textContent).toContain("src/a.ts");
    expect(undo).toHaveBeenCalledWith(commits[0]!.id);
  });

  it("offers another try when the commits cannot be read", async () => {
    show({ page: async () => null });
    expect(await screen.findByRole("button", { name: "Try again" })).toBeDefined();
  });
});
