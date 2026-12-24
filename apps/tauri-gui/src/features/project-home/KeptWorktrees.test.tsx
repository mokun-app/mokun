// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import {
  keptDifferences,
  keptHere,
  keptSize,
  readKeptWorktrees,
  type KeptWorktree
} from "../../domain/kept-worktrees.js";
import { KeptWorktreesBlock, type KeptWorktreesView } from "./KeptWorktrees.js";

const entries = readKeptWorktrees({
  success: true,
  worktrees: [
    {
      id: "subagent-a",
      projectRoot: "/work/orchard",
      path: "/work/orchard/.mokun/worktrees/subagent-a",
      keptAt: "2026-12-20T09:30:00.000Z",
      sessionId: "s1",
      reasons: [
        { path: "pears.txt", reason: "parent-changed", detail: "internal english detail" },
        { path: "crates", reason: "ignored-bulk" },
        { path: ".", reason: "run-ended-unmerged" },
        { path: "a.txt", reason: "error" },
        { path: "b.txt", reason: "error" }
      ],
      sizeBytes: 2_400_000,
      sizeComplete: false
    },
    {
      id: "subagent-b",
      projectRoot: "/work/orchard-fix",
      path: "/work/orchard-fix/.mokun/worktrees/subagent-b",
      keptAt: "2026-12-19T09:30:00.000Z",
      reasons: [],
      sizeBytes: 800,
      sizeComplete: true
    }
  ]
}) as KeptWorktree[];

function view(overrides: Partial<KeptWorktreesView> = {}): KeptWorktreesView {
  return { entries, failure: null, busy: false, discard: vi.fn(), ...overrides };
}

function show(model: KeptWorktreesView, onReveal = vi.fn()) {
  return render(
    <KeptWorktreesBlock
      mode="light"
      model={model}
      projectRoot="/work/orchard"
      chatTitle={(id) => (id === "s1" ? "Sort the harvest" : null)}
      revealLabel="Show in Files"
      onReveal={onReveal}
    />
  );
}

describe("kept sub-agent copies", () => {
  it("words the differences, never the runtime's detail, and counts the rest", () => {
    expect(keptDifferences(entries[0]!)).toEqual([
      "pears.txt was also changed in your project",
      "The folder crates was too large to copy over",
      "The copy could not be compared with your project",
      "and 2 more"
    ]);
    expect(keptDifferences(entries[1]!)).toEqual(["Left over from an earlier run"]);
    expect(keptSize(entries[0]!)).toBe("At least 2.4 MB");
    expect(keptSize(entries[1]!)).toBe("800 B");
  });

  it("says that only the user can change a consent file", () => {
    const entry = { ...entries[1]!, reasons: [{ path: ".mokun/hooks.json", reason: "consent" }] };
    expect(keptDifferences(entry)).toEqual([
      "Only you can change .mokun/hooks.json, so it was not copied over"
    ]);
  });

  it("keeps other listed projects' copies off the page but not a worktree of this one", () => {
    expect(keptHere(entries, "/work/orchard", []).map((entry) => entry.id)).toHaveLength(2);
    expect(
      keptHere(entries, "/work/orchard", ["/work/orchard", "/work/orchard-fix"]).map(
        (entry) => entry.id
      )
    ).toEqual(["subagent-a"]);
  });

  it("compares folders by where their links lead", () => {
    // The page and the recents spell the folders through links; the runtime names them resolved.
    const resolved = new Map([
      ["/links/orchard", "/work/orchard"],
      ["/links/fix", "/work/orchard-fix"]
    ]);
    const here = keptHere(entries, "/links/orchard", ["/links/fix"], resolved);
    expect(here.map((entry) => [entry.id, entry.projectRoot])).toEqual([
      ["subagent-a", "/links/orchard"]
    ]);
  });

  it("has no card while nothing was kept", () => {
    const { container } = show(view({ entries: [] }));
    expect(container.textContent).toBe("");
  });

  it("lists the copies, shows one in its folder and asks before discarding", () => {
    const model = view();
    const onReveal = vi.fn();
    show(model, onReveal);
    expect(screen.getByText("2 copies of the project")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    const sheet = within(screen.getByRole("dialog"));
    expect(sheet.getByText("Sort the harvest")).toBeTruthy();
    expect(sheet.getByText(/orchard-fix/)).toBeTruthy();
    expect(sheet.queryByText(/internal english detail/)).toBeNull();

    fireEvent.click(sheet.getAllByRole("button", { name: "Show in Files" })[0]!);
    expect(onReveal).toHaveBeenCalledWith("/work/orchard/.mokun/worktrees/subagent-a");

    fireEvent.click(sheet.getAllByRole("button", { name: "Discard" })[0]!);
    const alert = within(screen.getByRole("alertdialog"));
    expect(alert.getByText("Discard this copy?")).toBeTruthy();
    expect(model.discard).not.toHaveBeenCalled();
    fireEvent.click(alert.getByRole("button", { name: "Discard" }));
    expect(model.discard).toHaveBeenCalledWith(entries[0]);
  });
});
