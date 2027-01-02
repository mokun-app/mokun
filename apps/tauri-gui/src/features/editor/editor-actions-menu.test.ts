import { describe, expect, it, vi } from "vitest";
import { editorActionsEntries, type EditorActionsInput } from "./editor-actions-menu.js";

function input(overrides: Partial<EditorActionsInput> = {}): EditorActionsInput {
  return {
    active: { dirty: true, isText: true, loading: false },
    wordWrap: true,
    shortcuts: {
      save: "Ctrl+S",
      find: "Ctrl+F",
      gotoLine: "Ctrl+G",
      toggleComment: "Ctrl+/",
      addToChat: "Ctrl+L"
    },
    revealInOsLabel: "Show in Explorer",
    save: vi.fn(),
    reload: vi.fn(),
    command: vi.fn(),
    toggleWordWrap: vi.fn(),
    addToChat: vi.fn(),
    revealInExplorer: vi.fn(),
    revealInOs: vi.fn(),
    openExternal: vi.fn(),
    closeAll: vi.fn(),
    ...overrides
  };
}

const labels = (entries: ReturnType<typeof editorActionsEntries>): string[] =>
  entries.map((entry) => (entry.kind === "item" ? entry.label : "—"));

describe("editorActionsEntries", () => {
  it("lists the Mac's actions in its order, with the platform's file manager", () => {
    expect(labels(editorActionsEntries(input()))).toEqual([
      "Save",
      "Reload from disk",
      "—",
      "Find…",
      "Find and replace…",
      "Go to line…",
      "Toggle line comment",
      "Word wrap",
      "—",
      "Add to chat",
      "Show in the file list",
      "Show in Explorer",
      "Open in external app",
      "—",
      "Close all tabs"
    ]);
  });

  it("runs the engine's commands and marks word wrap", () => {
    const given = input();
    const entries = editorActionsEntries(given);
    const pick = (id: string) => {
      const entry = entries.find((candidate) => candidate.id === id);
      if (entry?.kind !== "item") throw new Error(id);
      return entry;
    };
    pick("editor-find-replace").onSelect();
    pick("editor-toggle-comment").onSelect();
    expect(given.command).toHaveBeenNthCalledWith(1, "findReplace");
    expect(given.command).toHaveBeenNthCalledWith(2, "toggleComment");
    expect(pick("editor-word-wrap").icon).toBe("check");
    expect(pick("editor-save").shortcut).toBe("Ctrl+S");
  });

  it("disables what the shown file cannot do and keeps only Close all without a tab", () => {
    const clean = editorActionsEntries(
      input({ active: { dirty: false, isText: false, loading: false } })
    );
    const off = clean.flatMap((entry) =>
      entry.kind === "item" && entry.disabled ? [entry.id] : []
    );
    expect(off).toEqual([
      "editor-save",
      "editor-find",
      "editor-find-replace",
      "editor-goto-line",
      "editor-toggle-comment",
      "editor-add-to-chat"
    ]);
    expect(labels(editorActionsEntries(input({ active: null })))).toEqual(["Close all tabs"]);
  });
});
