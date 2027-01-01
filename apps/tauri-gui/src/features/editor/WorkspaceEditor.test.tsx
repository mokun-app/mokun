// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createRef } from "react";
import { WorkspaceEditor, type EditorFileIO, type EditorOpenRequest } from "./WorkspaceEditor.js";
import type { EditorHandle } from "./editor-adapter.js";
import { createWorkspaceFileEvents } from "../../domain/workspace-file-events.js";

interface Disk {
  files: Map<string, { content: string; mtime: number }>;
  writes: Array<Record<string, unknown>>;
}

function fakeIO(disk: Disk, overrides: Partial<EditorFileIO> = {}): EditorFileIO {
  return {
    readFile: async (path) => {
      const file = disk.files.get(path);
      if (!file) return { ok: false as const, error: `File not found: ${path}` };
      return { ok: true as const, content: file.content, modifiedAtMs: file.mtime };
    },
    readFileBase64: async (path) => ({
      ok: true as const,
      contentBase64: "iVBORw0KGgo=",
      mimeType: "image/png",
      modifiedAtMs: 1,
      sizeBytes: path.length
    }),
    writeFile: async (path, content, expectedModifiedAtMs, force) => {
      disk.writes.push({ path, content, expectedModifiedAtMs, force });
      const mtime = (disk.files.get(path)?.mtime ?? 0) + 100;
      disk.files.set(path, { content, mtime });
      return { ok: true as const, modifiedAtMs: mtime };
    },
    ...overrides
  };
}

function setup(initial: Record<string, string>, overrides: Partial<EditorFileIO> = {}) {
  const disk: Disk = {
    files: new Map(
      Object.entries(initial).map(([path, content]) => [path, { content, mtime: 10 }])
    ),
    writes: []
  };
  const handle = createRef<EditorHandle | null>() as React.MutableRefObject<EditorHandle | null>;
  const fileEvents = createWorkspaceFileEvents();
  const onActivePathChange = vi.fn();
  const onOpenExternal = vi.fn();
  const onRevealInExplorer = vi.fn();
  let nonce = 0;
  let revision = 0;
  let request: EditorOpenRequest | null = null;
  const io = fakeIO(disk, overrides);
  const ui = () => (
    <WorkspaceEditor
      mode="light"
      fileIO={io}
      workspaceRoot="/w"
      openRequest={request}
      filesRevision={revision}
      fileEvents={fileEvents}
      handleRef={handle}
      onActivePathChange={onActivePathChange}
      onOpenExternal={onOpenExternal}
      onRevealInExplorer={onRevealInExplorer}
      renderFile={(path, at) => <p>{`viewer ${path} @${at}`}</p>}
    />
  );
  const view = render(ui());
  return {
    disk,
    handle,
    fileEvents,
    onActivePathChange,
    onOpenExternal,
    onRevealInExplorer,
    open(path: string, pinned = true, reveal?: EditorOpenRequest["reveal"]) {
      nonce += 1;
      request = { path, pinned, nonce, ...(reveal ? { reveal } : {}) };
      view.rerender(ui());
    },
    bumpRevision() {
      revision += 1;
      view.rerender(ui());
    }
  };
}

const tabs = (): string[] =>
  screen.queryAllByRole("tab").map((tab) => tab.getAttribute("aria-label") ?? "");

async function shown(text: string): Promise<void> {
  await waitFor(() => expect(document.querySelector(".cm-content")?.textContent).toContain(text));
}

describe("WorkspaceEditor", () => {
  it("shows a table in its viewer, a search hit in its text, and follows the file", async () => {
    const ed = setup({ "rows.csv": "a,b\n1,2\n" });
    ed.open("rows.csv");
    expect(await screen.findByText("viewer /w/rows.csv @10")).toBeDefined();
    ed.disk.files.set("rows.csv", { content: "a,b\n3,4\n", mtime: 20 });
    ed.bumpRevision();
    expect(await screen.findByText("viewer /w/rows.csv @20")).toBeDefined();
    ed.open("rows.csv", true, { line: 2 });
    await shown("3,4");
    expect(screen.queryByText(/^viewer/)).toBeNull();
  });

  it("shows a file that is no text in its viewer, and re-reads it when it moved", async () => {
    let modifiedAtMs = 5;
    const ed = setup(
      {},
      {
        readFile: async () => ({
          ok: false as const,
          error: "Not a text file: report.pdf",
          reason: "not_text_file",
          sizeBytes: 9,
          modifiedAtMs
        })
      }
    );
    ed.open("report.pdf");
    expect(await screen.findByText("viewer /w/report.pdf @5")).toBeDefined();
    modifiedAtMs = 6;
    ed.bumpRevision();
    expect(await screen.findByText("viewer /w/report.pdf @6")).toBeDefined();
    ed.open("data.bin");
    await waitFor(() => expect(screen.queryByText(/^viewer/)).toBeNull());
  });

  it("reveals the requested line on open and again for an already open file", async () => {
    const ed = setup({ "a.ts": "one\ntwo\nthree\nfour\n" });
    const status = () => screen.getByRole("status", { name: "Editor status" }).textContent ?? "";
    ed.open("a.ts", true, { line: 3 });
    await shown("three");
    await waitFor(() => expect(status()).toContain("Ln 3, Col 1"));
    ed.open("a.ts", true, { line: 2, endLine: 2 });
    await waitFor(() => expect(status()).toContain("Ln 2, Col 1"));
  });

  it("opens preview tabs that the next preview replaces, pinned tabs that stay", async () => {
    const ed = setup({ "src/a.ts": "const a = 1;\n", "b.ts": "b\n", "c.ts": "c\n" });
    expect(screen.getByText("No file open")).toBeDefined();
    ed.open("src/a.ts", false);
    await shown("const a = 1;");
    expect(tabs()).toEqual(["src/a.ts (preview)"]);
    expect(ed.onActivePathChange).toHaveBeenLastCalledWith("src/a.ts");
    ed.open("b.ts", false);
    await shown("b");
    expect(tabs()).toEqual(["b.ts (preview)"]);
    ed.open("c.ts", true);
    await shown("c");
    expect(tabs()).toEqual(["b.ts (preview)", "c.ts"]);
    // Double-click pins a preview tab.
    fireEvent.doubleClick(screen.getByRole("tab", { name: "b.ts (preview)" }));
    expect(tabs()).toEqual(["b.ts", "c.ts"]);
    // Breadcrumb + status bar.
    expect(screen.getByRole("navigation", { name: "File path" }).textContent).toContain("c.ts");
    const status = screen.getByRole("status", { name: "Editor status" });
    expect(status.textContent).toContain("Ln 1, Col 1");
    expect(status.textContent).toContain("TypeScript");
    expect(status.textContent).toContain("LF");
    expect(status.textContent).toContain("UTF-8");
  });

  it("offers the Editor actions menu: reload asks first when dirty, Close all tabs empties the strip", async () => {
    const ed = setup({ "a.ts": "// a\n", "b.ts": "b\n" });
    ed.open("a.ts", true);
    await shown("// a");
    ed.open("b.ts", true);
    await shown("b");
    fireEvent.click(screen.getByRole("button", { name: "Editor actions" }));
    const names = screen.getAllByRole("menuitem").map((item) => item.textContent ?? "");
    expect(names.some((name) => name.startsWith("Reload from disk"))).toBe(true);
    expect(names.some((name) => name.startsWith("Word wrap"))).toBe(true);
    fireEvent.click(screen.getByRole("menuitem", { name: /^Close all tabs/ }));
    await waitFor(() => expect(tabs()).toEqual([]));
  });

  it("marks a file with unsaved edits next to the breadcrumb", async () => {
    const ed = setup({ "a.ts": "// a\n" });
    ed.open("a.ts", true);
    await shown("// a");
    expect(screen.queryByText("Unsaved")).toBeNull();
    act(() => ed.handle.current?.replaceContent("a.ts", "// a\nmore\n"));
    await waitFor(() => expect(screen.getByText("Unsaved")).toBeDefined());
  });

  it("tracks dirtiness, pins on edit and saves with Mod+S against the load baseline", async () => {
    const ed = setup({ "a.ts": "// a\n" });
    ed.open("a.ts", false);
    await shown("// a");
    act(() => ed.handle.current?.replaceContent("a.ts", "// a\nconst x = 1;\n"));
    await waitFor(() => expect(tabs()).toEqual(["a.ts (unsaved)"]));
    fireEvent.keyDown(document.querySelector(".cm-content") as Element, {
      key: "s",
      code: "KeyS",
      ctrlKey: true
    });
    await waitFor(() => expect(ed.disk.writes).toHaveLength(1));
    expect(ed.disk.writes[0]).toEqual({
      path: "a.ts",
      content: "// a\nconst x = 1;\n",
      expectedModifiedAtMs: 10,
      force: undefined
    });
    await waitFor(() => expect(tabs()).toEqual(["a.ts"]));
    expect(await screen.findByText("Saved")).toBeDefined();
  });

  it("offers reload-or-overwrite on a save conflict, never a silent overwrite", async () => {
    let conflictOnce = true;
    const writes: Array<boolean | undefined> = [];
    const ed = setup(
      { "a.ts": "v1" },
      {
        writeFile: async (_path, _content, _expected, force) => {
          writes.push(force);
          if (conflictOnce && !force) {
            conflictOnce = false;
            return { ok: false as const, conflict: true };
          }
          return { ok: true as const, modifiedAtMs: 300 };
        }
      }
    );
    ed.open("a.ts");
    await shown("v1");
    act(() => ed.handle.current?.replaceContent("a.ts", "v2"));
    fireEvent.click(await screen.findByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Changed on disk since you opened it/)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Overwrite" }));
    await waitFor(() => expect(writes).toEqual([undefined, true]));
    await waitFor(() => expect(screen.queryByText(/Changed on disk since/)).toBeNull());
  });

  it("reloads clean tabs on disk changes and asks before touching dirty ones", async () => {
    const ed = setup({ "a.ts": "one\n", "b.ts": "bee\n" });
    ed.open("a.ts");
    await shown("one");
    ed.open("b.ts");
    await shown("bee");
    act(() => ed.handle.current?.replaceContent("b.ts", "bee mine\n"));
    ed.disk.files.set("a.ts", { content: "one changed\n", mtime: 50 });
    ed.disk.files.set("b.ts", { content: "bee theirs\n", mtime: 60 });
    ed.bumpRevision();
    await waitFor(() => expect(ed.handle.current?.getContent("a.ts")).toBe("one changed\n"));
    expect(await screen.findByText(/Changed on disk\. Reload/)).toBeDefined();
    expect(ed.handle.current?.getContent("b.ts")).toBe("bee mine\n");
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    await shown("bee theirs");
    expect(tabs()).toEqual(["a.ts", "b.ts"]);

    ed.disk.files.delete("b.ts");
    ed.bumpRevision();
    expect(await screen.findByText(/Deleted from disk/)).toBeDefined();
    expect(ed.handle.current?.getContent("b.ts")).toBe("bee theirs\n");
  });

  it("follows explorer renames and deletions", async () => {
    const ed = setup({ "src/a.ts": "a\n" });
    ed.open("src/a.ts");
    await shown("a");
    act(() => ed.fileEvents.emit({ kind: "renamed", from: "src", to: "lib" }));
    await waitFor(() => expect(tabs()).toEqual(["lib/a.ts"]));
    expect(ed.onActivePathChange).toHaveBeenLastCalledWith("lib/a.ts");
    expect(ed.handle.current?.getContent("lib/a.ts")).toBe("a\n");
    act(() => ed.fileEvents.emit({ kind: "deleted", path: "lib/a.ts" }));
    expect(await screen.findByText(/Deleted from disk/)).toBeDefined();
  });

  it("confirms before discarding a dirty tab and supports the tab menu + shortcuts", async () => {
    const ed = setup({ "a.ts": "a", "b.ts": "b", "c.ts": "c" });
    ed.open("a.ts");
    await shown("a");
    ed.open("b.ts");
    await shown("b");
    ed.open("c.ts");
    await shown("c");
    // Ctrl+Tab cycles (wraps to the first tab).
    fireEvent.keyDown(screen.getByRole("tab", { name: "c.ts" }), { key: "Tab", ctrlKey: true });
    await shown("a");
    act(() => ed.handle.current?.replaceContent("a.ts", "a!"));
    fireEvent.keyDown(document.querySelector(".cm-content") as Element, {
      key: "w",
      ctrlKey: true
    });
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("Do you want to save the changes you made to a.ts?");
    fireEvent.click(within(dialog).getByRole("button", { name: "Don't save" }));
    await waitFor(() => expect(tabs()).toEqual(["b.ts", "c.ts"]));
    fireEvent.contextMenu(screen.getByRole("tab", { name: "b.ts" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Close others" }));
    await waitFor(() => expect(tabs()).toEqual(["b.ts"]));
    fireEvent.contextMenu(screen.getByRole("tab", { name: "b.ts" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Show in the file list" }));
    expect(ed.onRevealInExplorer).toHaveBeenCalledWith("b.ts");
    // Middle-click closes.
    fireEvent(
      screen.getByRole("tab", { name: "b.ts" }),
      new MouseEvent("auxclick", { bubbles: true, button: 1 })
    );
    await waitFor(() => expect(tabs()).toEqual([]));
  });

  it("previews Markdown live, renders images and explains refused files", async () => {
    const ed = setup(
      { "README.md": "# Title\n\nBody text\n" },
      {
        readFile: async (path) =>
          path === "README.md"
            ? { ok: true as const, content: "# Title\n\nBody text\n", modifiedAtMs: 1 }
            : { ok: false as const, error: "Not a text file: data.bin", sizeBytes: 2048 }
      }
    );
    ed.open("README.md");
    await shown("# Title");
    fireEvent.click(screen.getByRole("radio", { name: "Split" }));
    const preview = await screen.findByLabelText("Markdown preview");
    await waitFor(() => expect(within(preview).getByText("Title")).toBeDefined());
    act(() => ed.handle.current?.replaceContent("README.md", "# Renamed\n"));
    await waitFor(() => expect(within(preview).getByText("Renamed")).toBeDefined());

    ed.open("shot.png");
    const image = await screen.findByRole("img", { name: "shot.png" });
    expect(image.getAttribute("src")).toBe("data:image/png;base64,iVBORw0KGgo=");
    expect(screen.getByRole("status", { name: "Editor status" }).textContent).toContain("Image");

    ed.open("data.bin");
    expect(
      await screen.findByText("This file is not displayed because it is binary")
    ).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Open in external app" }));
    expect(ed.onOpenExternal).toHaveBeenCalledWith("/w/data.bin");
  });
});
