import { describe, expect, it, vi } from "vitest";
import { editorTabMenuEntries } from "./editor-tab-menu.js";
import { EMPTY_TABS, openTab, updateTab } from "./editor-tabs.js";

function state() {
  let tabs = openTab(EMPTY_TABS, "a.ts", { pinned: true }).state;
  tabs = openTab(tabs, "b.ts", { pinned: true }).state;
  return updateTab(tabs, "b.ts", { dirty: true });
}

describe("editorTabMenuEntries", () => {
  it("lists VS Code tab commands and disables empty scopes", () => {
    const actions = {
      close: vi.fn(),
      copy: vi.fn(),
      absolutePath: (path: string) => `/w/${path}`,
      revealInExplorer: vi.fn()
    };
    const entries = editorTabMenuEntries(state(), "b.ts", "Ctrl+W", actions);
    expect(
      entries.map((entry) =>
        entry.kind === "item" ? `${entry.label}${entry.disabled ? " (off)" : ""}` : "—"
      )
    ).toEqual([
      "Close",
      "Close others",
      "Close to the right (off)",
      "Close saved",
      "Close all",
      "—",
      "Copy path",
      "Copy relative path",
      "—",
      "Reveal in Explorer view"
    ]);
    for (const entry of entries) if (entry.kind === "item") entry.onSelect();
    expect(actions.close).toHaveBeenCalledWith("self", "b.ts");
    expect(actions.close).toHaveBeenCalledWith("others", "b.ts");
    expect(actions.copy).toHaveBeenCalledWith("/w/b.ts");
    expect(actions.copy).toHaveBeenCalledWith("b.ts");
    expect(actions.revealInExplorer).toHaveBeenCalledWith("b.ts");
    const close = entries[0];
    expect(close?.kind === "item" && close.shortcut).toBe("Ctrl+W");
  });

  it("disables copy/reveal when the owner cannot serve them", () => {
    const entries = editorTabMenuEntries(state(), "a.ts", "⌘W", {
      close: vi.fn(),
      copy: vi.fn(),
      absolutePath: () => null
    });
    const off = entries.flatMap((entry) =>
      entry.kind === "item" && entry.disabled ? [entry.label] : []
    );
    expect(off).toEqual(["Copy path", "Reveal in Explorer view"]);
  });

  it("offers Keep open for a preview tab and the OS file manager by its platform name", () => {
    const preview = openTab(EMPTY_TABS, "p.ts", { pinned: false }).state;
    const actions = {
      close: vi.fn(),
      copy: vi.fn(),
      absolutePath: (path: string) => `/w/${path}`,
      pin: vi.fn(),
      revealInOs: vi.fn(),
      revealInOsLabel: "Show in Explorer"
    };
    const entries = editorTabMenuEntries(preview, "p.ts", "Ctrl+W", actions);
    const pick = (id: string) => {
      const entry = entries.find((candidate) => candidate.id === id);
      if (entry?.kind !== "item") throw new Error(id);
      return entry;
    };
    pick("tab-keep-open").onSelect();
    pick("tab-reveal-os").onSelect();
    expect(actions.pin).toHaveBeenCalledWith("p.ts");
    expect(actions.revealInOs).toHaveBeenCalledWith("p.ts");
    expect(pick("tab-reveal-os").label).toBe("Show in Explorer");
    // A kept tab has nothing to keep.
    expect(
      editorTabMenuEntries(state(), "a.ts", "Ctrl+W", actions).some(
        (entry) => entry.id === "tab-keep-open"
      )
    ).toBe(false);
  });
});
