import { describe, expect, it, vi } from "vitest";
import {
  explorerAbsolutePath,
  explorerContextMenuEntries,
  isContextMenuKey,
  type ExplorerMenuActions
} from "./explorer-context-menu.js";

function labels(entries: ReturnType<typeof explorerContextMenuEntries>): string[] {
  return entries.map((entry) => (entry.kind === "item" ? entry.label : "—"));
}

function run(entries: ReturnType<typeof explorerContextMenuEntries>, label: string): void {
  const entry = entries.find((candidate) => candidate.kind === "item" && candidate.label === label);
  if (entry?.kind !== "item") throw new Error(`missing ${label}`);
  entry.onSelect();
}

function allActions(): Required<ExplorerMenuActions> {
  return {
    open: vi.fn(),
    openInCanvas: vi.fn(),
    openInDesign: vi.fn(),
    openExternal: vi.fn(),
    openIsExternal: false,
    readOnly: false,
    reveal: vi.fn(),
    copy: vi.fn(),
    newFile: vi.fn(),
    newFolder: vi.fn(),
    rename: vi.fn(),
    duplicate: vi.fn(),
    delete: vi.fn(),
    mention: vi.fn(),
    workingFolder: false
  };
}

describe("explorerAbsolutePath", () => {
  it("joins POSIX roots with forward slashes", () => {
    expect(explorerAbsolutePath("/Users/me/repo/", "src/a.ts")).toBe("/Users/me/repo/src/a.ts");
    expect(explorerAbsolutePath("/Users/me/repo", "")).toBe("/Users/me/repo");
  });

  it("keeps the Windows separator style of the root", () => {
    expect(explorerAbsolutePath("C:\\repo\\", "src/a.ts")).toBe("C:\\repo\\src\\a.ts");
    expect(explorerAbsolutePath("\\\\server\\share", "a/b")).toBe("\\\\server\\share\\a\\b");
  });
});

describe("explorerContextMenuEntries", () => {
  it("offers the full file menu with the platform reveal label", () => {
    const actions = allActions();
    const entries = explorerContextMenuEntries(
      { path: "src/a.ts", isDirectory: false },
      "/w",
      "Reveal in Finder",
      actions
    );
    expect(labels(entries)).toEqual([
      "New file…",
      "New folder…",
      "—",
      "Open",
      "Open in external app",
      "Reveal in Finder",
      "Mention in chat",
      "—",
      "Copy path",
      "Copy relative path",
      "—",
      "Rename…",
      "Duplicate",
      "Delete…"
    ]);
    for (const label of labels(entries)) if (label !== "—") run(entries, label);
    expect(actions.open).toHaveBeenCalledWith("src/a.ts");
    expect(actions.openExternal).toHaveBeenCalledWith("/w/src/a.ts");
    expect(actions.reveal).toHaveBeenCalledWith("/w/src/a.ts");
    expect(actions.mention).toHaveBeenCalledWith("src/a.ts");
    expect(actions.copy).toHaveBeenNthCalledWith(1, "/w/src/a.ts");
    expect(actions.copy).toHaveBeenNthCalledWith(2, "src/a.ts");
    // Creating from a file targets its folder.
    expect(actions.newFile).toHaveBeenCalledWith("src");
    expect(actions.newFolder).toHaveBeenCalledWith("src");
    expect(actions.rename).toHaveBeenCalledWith("src/a.ts");
    expect(actions.duplicate).toHaveBeenCalledWith("src/a.ts");
    expect(actions.delete).toHaveBeenCalledWith("src/a.ts");
    const deleteEntry = entries.find((entry) => entry.kind === "item" && entry.label === "Delete…");
    expect(deleteEntry?.kind === "item" && deleteEntry.destructive).toBe(true);
  });

  it("offers Open in Canvas on HTML pages only, with the absolute path", () => {
    const actions = allActions();
    const page = explorerContextMenuEntries(
      { path: ".mokun/mockups/checkout/index.html", isDirectory: false },
      "/w",
      "Reveal in Finder",
      actions
    );
    run(page, "Open in Canvas");
    expect(actions.openInCanvas).toHaveBeenCalledWith("/w/.mokun/mockups/checkout/index.html");
    for (const target of [
      { path: "src/a.ts", isDirectory: false },
      { path: "pages.html", isDirectory: true }
    ]) {
      expect(
        labels(explorerContextMenuEntries(target, "/w", "Reveal in Finder", actions))
      ).not.toContain("Open in Canvas");
    }
    const { openInCanvas: _unused, ...withoutCanvas } = allActions();
    expect(
      labels(
        explorerContextMenuEntries(
          { path: "index.html", isDirectory: false },
          "/w",
          "Reveal in Finder",
          withoutCanvas
        )
      )
    ).not.toContain("Open in Canvas");
  });

  it("offers Open in Design on HTML pages only, with the workspace-relative path", () => {
    const actions = allActions();
    const page = explorerContextMenuEntries(
      { path: ".mokun/mockups/checkout/index.html", isDirectory: false },
      "/w",
      "Reveal in Finder",
      actions
    );
    expect(labels(page).slice(3, 8)).toEqual([
      "Open",
      "Open in external app",
      "Reveal in Finder",
      "Open in Canvas",
      "Open in Design"
    ]);
    run(page, "Open in Design");
    expect(actions.openInDesign).toHaveBeenCalledWith(".mokun/mockups/checkout/index.html");
    for (const target of [
      { path: "src/a.ts", isDirectory: false },
      { path: "pages.html", isDirectory: true }
    ]) {
      const entries = explorerContextMenuEntries(target, "/w", "Reveal in Finder", actions);
      expect(labels(entries)).not.toContain("Open in Design");
    }
  });

  it("offers Open in Design for a PowerPoint file, not for a template or a folder", () => {
    const actions = allActions();
    const menu = (target: { path: string; isDirectory: boolean }) =>
      labels(explorerContextMenuEntries(target, "/w", "Reveal in Finder", actions));
    expect(menu({ path: "docs/review.pptx", isDirectory: false })).toContain("Open in Design");
    expect(menu({ path: "docs/review.potx", isDirectory: false })).not.toContain("Open in Design");
    expect(menu({ path: "docs/review.pptx", isDirectory: true })).not.toContain("Open in Design");
  });

  it("leaves Open in Design out where no design can be started", () => {
    const { openInDesign: _unused, ...withoutDesign } = allActions();
    const entries = explorerContextMenuEntries(
      { path: "index.html", isDirectory: false },
      "/w",
      "Reveal in Finder",
      withoutDesign
    );
    expect(labels(entries)).not.toContain("Open in Design");
  });

  it("creates inside folders and omits file-only items", () => {
    const actions = allActions();
    const entries = explorerContextMenuEntries(
      { path: "src", isDirectory: true },
      "/w",
      "Show in Files",
      actions
    );
    expect(labels(entries)).not.toContain("Open");
    run(entries, "New file…");
    expect(actions.newFile).toHaveBeenCalledWith("src");
  });

  it("offers only create / reveal / copy on the tree background (root)", () => {
    const entries = explorerContextMenuEntries(
      { path: "", isDirectory: true },
      "/w",
      "Show in Explorer",
      allActions()
    );
    expect(labels(entries)).toEqual([
      "New file…",
      "New folder…",
      "—",
      "Show in Explorer",
      "—",
      "Copy path"
    ]);
  });

  it("leaves out the second open entry when open already launches the OS app", () => {
    const entries = explorerContextMenuEntries(
      { path: "a.md", isDirectory: false },
      "/f",
      "Reveal in Finder",
      { ...allActions(), openIsExternal: true }
    );
    expect(labels(entries).slice(0, 5)).toEqual([
      "New file…",
      "New folder…",
      "—",
      "Open",
      "Reveal in Finder"
    ]);
  });

  it("offers a read-only folder only open, reveal and copy", () => {
    const actions = {
      ...allActions(),
      openIsExternal: true,
      readOnly: true,
      workingFolder: true
    };
    const file = explorerContextMenuEntries(
      { path: "docs/a.md", isDirectory: false },
      "/f",
      "Reveal in Finder",
      actions
    );
    expect(labels(file)).toEqual(["Open", "Reveal in Finder", "Copy path", "Copy relative path"]);
    const background = explorerContextMenuEntries(
      { path: "", isDirectory: true },
      "/f",
      "Reveal in Finder",
      actions
    );
    expect(labels(background)).toEqual(["Reveal in Finder", "Copy path"]);
  });

  it("disables actions that are not wired instead of hiding them", () => {
    const entries = explorerContextMenuEntries(
      { path: "a.ts", isDirectory: false },
      "/w",
      "Show in Explorer",
      { copy: vi.fn() }
    );
    const disabled = entries.flatMap((entry) =>
      entry.kind === "item" && entry.disabled === true ? [entry.label] : []
    );
    expect(disabled).toEqual([
      "New file…",
      "New folder…",
      "Open",
      "Open in external app",
      "Show in Explorer",
      "Rename…",
      "Duplicate",
      "Delete…"
    ]);
  });
});

describe("isContextMenuKey", () => {
  it("accepts Shift+F10 and the ContextMenu key only", () => {
    expect(isContextMenuKey({ key: "ContextMenu", shiftKey: false })).toBe(true);
    expect(isContextMenuKey({ key: "F10", shiftKey: true })).toBe(true);
    expect(isContextMenuKey({ key: "F10", shiftKey: false })).toBe(false);
    expect(isContextMenuKey({ key: "Enter", shiftKey: true })).toBe(false);
  });
});
