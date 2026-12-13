import { describe, expect, it, vi } from "vitest";
import { historyMenuEntries, withHistoryEntries } from "./design-history-menu.js";

const change = { id: "r1", source: "user" as const, kind: "edit", label: "x", startedAt: 1 };
const history = (patch: { undo?: typeof change | null; redo?: typeof change | null } = {}) => ({
  undo: change as typeof change | null,
  redo: null as typeof change | null,
  run: vi.fn(),
  shortcuts: { undo: "⌘Z", redo: "⇧⌘Z" },
  ...patch
});

describe("historyMenuEntries", () => {
  it("shows the platform's chords and runs the step it names", () => {
    const source = history();
    const [undo, redo] = historyMenuEntries(source);
    expect(undo).toMatchObject({ kind: "item", shortcut: "⌘Z", disabled: false });
    expect(redo).toMatchObject({ kind: "item", shortcut: "⇧⌘Z", disabled: true });
    if (undo?.kind === "item") undo.onSelect();
    expect(source.run).toHaveBeenCalledWith("undo");
  });

  it("disables an entry the history does not offer", () => {
    const [undo, redo] = historyMenuEntries(history({ undo: null, redo: change }));
    expect(undo).toMatchObject({ disabled: true });
    expect(redo).toMatchObject({ disabled: false });
  });
});

describe("withHistoryEntries", () => {
  const other = [{ kind: "item" as const, id: "a", label: "A", onSelect: () => undefined }];

  it("leads the menu with the history group and a separator", () => {
    const ids = withHistoryEntries(other, history()).map((entry) => entry.id);
    expect(ids).toEqual(["history-undo", "history-redo", "history-separator", "a"]);
  });

  it("leaves a menu without a history as it is", () => {
    expect(withHistoryEntries(other, null)).toBe(other);
  });

  it("is the group alone when the menu has nothing else", () => {
    expect(withHistoryEntries([], history()).map((entry) => entry.id)).toEqual([
      "history-undo",
      "history-redo"
    ]);
  });
});
