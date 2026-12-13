// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createWorkspaceFileIO } from "../../app/workspace-file-io.js";
import {
  FOLDER_REFERENCE_TARGET,
  onFolderReferenceDrag,
  type FolderReferenceDrag
} from "../../application/folder-reference-drag.js";
import { WorkingFolderPanel, type WorkingFolderPanelProps } from "./WorkingFolderPanel.js";

const ROOT = "/Users/me/notes";

interface FakeFolder {
  paths: string[];
  access: "read" | "write";
  changes: Array<{ path: string; change: string; runId: string; undoPath: string }>;
}

function fakeRuntime(folder: FakeFolder) {
  const executeRaw = vi.fn(async (method: string, params?: unknown) => {
    const request = (params ?? {}) as { path?: string; op?: string };
    const ok = (result: unknown) => ({ kind: "ok" as const, id: "1", result });
    if (method === "workingFolderStatus") {
      return ok({
        success: true,
        root: ROOT,
        access: folder.access,
        changes: folder.changes
      });
    }
    if (method === "listWorkspaceFiles") {
      const dir = request.path ?? "";
      const prefix = dir ? `${dir}/` : "";
      const entries = folder.paths
        .map((raw) => ({ path: raw.replace(/\/$/, ""), isDirectory: raw.endsWith("/") }))
        .filter(
          (entry) => entry.path.startsWith(prefix) && !entry.path.slice(prefix.length).includes("/")
        )
        .map((entry) => ({ ...entry, name: entry.path.split("/").pop() ?? entry.path }));
      return ok({ success: true, entries, truncated: false });
    }
    if (method === "workspaceFileOperation") {
      return ok({
        success: true,
        path: request.path,
        runId: "run-9",
        undoPath: `${ROOT}/${request.path}`
      });
    }
    return ok({ success: true, results: [] });
  });
  return { executeRaw, io: createWorkspaceFileIO({ executeRaw }, "working-folder") };
}

const noopAsync = async () => true;

function panel(
  folder: FakeFolder,
  overrides: Partial<WorkingFolderPanelProps> = {}
): { props: WorkingFolderPanelProps; runtime: ReturnType<typeof fakeRuntime> } {
  const runtime = fakeRuntime(folder);
  const props: WorkingFolderPanelProps = {
    mode: "light",
    io: runtime.io,
    sessionId: "s1",
    folderPath: ROOT,
    filesRevision: 0,
    generating: false,
    onUndoOperation: vi.fn(noopAsync),
    onChangeFolder: vi.fn(noopAsync),
    onOpenCanvas: vi.fn(),
    onOpenExternal: vi.fn(),
    onReveal: vi.fn(),
    revealLabel: "Show in Finder",
    ...overrides
  };
  return { props, runtime };
}

const row = (path: string) => screen.findByRole("treeitem", { name: path });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const writable: FakeFolder = {
  access: "write",
  paths: ["docs/", "docs/plan.md", "docs/draft.md", "todo.md", "old.md"],
  changes: [
    { path: "docs/plan.md", change: "created", runId: "r1", undoPath: `${ROOT}/docs/plan.md` },
    { path: "todo.md", change: "modified", runId: "r2", undoPath: `${ROOT}/todo.md` },
    { path: "gone.md", change: "deleted", runId: "r3", undoPath: `${ROOT}/gone.md` }
  ]
};

describe("WorkingFolderPanel", () => {
  it("shows the folder named by its path, addressed with root working-folder only", async () => {
    const { props, runtime } = panel(writable);
    render(<WorkingFolderPanel {...props} />);
    expect(await screen.findByText("notes")).toBeDefined();
    expect(screen.getByText("notes").getAttribute("title")).toBe(ROOT);
    expect(await row("docs")).toBeDefined();
    expect(screen.queryByLabelText("Read-only")).toBeNull();
    const listings = runtime.executeRaw.mock.calls.filter(([m]) => m === "listWorkspaceFiles");
    expect(listings.length).toBeGreaterThan(0);
    for (const [, params] of listings) expect(params).toMatchObject({ root: "working-folder" });
  });

  it("marks created as new and modified as changed, with a roll-up dot and a count", async () => {
    const { props } = panel(writable);
    render(<WorkingFolderPanel {...props} />);
    const todo = await row("todo.md");
    expect(within(todo).getByTitle("Changed in this chat").textContent).toBe("changed");
    expect(within(await row("docs")).getByLabelText("Contains changes")).toBeDefined();
    fireEvent.click(await row("docs"));
    const plan = await row("docs/plan.md");
    expect(within(plan).getByTitle("Created in this chat").textContent).toBe("new");
    // No git letters, nothing for a file the chat did not touch, and the deleted one has no row.
    expect(within(await row("docs/draft.md")).queryByTitle(/this chat/)).toBeNull();
    expect(screen.queryByRole("treeitem", { name: "gone.md" })).toBeNull();
    // The count, like the marks, leaves out the deleted file.
    expect(screen.getByText("2 changed in this chat")).toBeDefined();
  });

  it("opens what the Canvas renders there on a click, by its absolute path", async () => {
    const { props } = panel(writable);
    render(<WorkingFolderPanel {...props} />);
    const todo = await row("todo.md");
    fireEvent.click(todo);
    expect(props.onOpenCanvas).toHaveBeenLastCalledWith(`${ROOT}/todo.md`);
    fireEvent.doubleClick(todo);
    expect(props.onOpenCanvas).toHaveBeenLastCalledWith(`${ROOT}/todo.md`);
    fireEvent.click(await row("docs"));
    fireEvent.click(await row("docs/plan.md"));
    expect(props.onOpenCanvas).toHaveBeenLastCalledWith(`${ROOT}/docs/plan.md`);
    expect(props.onOpenExternal).not.toHaveBeenCalled();
  });

  it("opens a file the Canvas cannot render with the system app on Enter or double-click, never on a single click", async () => {
    const { props } = panel({ ...writable, paths: [...writable.paths, "bundle.zip"] });
    render(<WorkingFolderPanel {...props} />);
    const bundle = await row("bundle.zip");
    fireEvent.click(bundle);
    expect(props.onOpenExternal).not.toHaveBeenCalled();
    expect(props.onOpenCanvas).not.toHaveBeenCalled();
    fireEvent.doubleClick(bundle);
    expect(props.onOpenExternal).toHaveBeenCalledWith(`${ROOT}/bundle.zip`);
    expect(props.onOpenCanvas).not.toHaveBeenCalled();
    fireEvent.keyDown(bundle, { key: "Enter" });
    expect(props.onOpenExternal).toHaveBeenCalledTimes(2);
  });

  it("offers file operations only with write access", async () => {
    const write = panel(writable);
    const view = render(<WorkingFolderPanel {...write.props} />);
    fireEvent.contextMenu(await row("todo.md"));
    const labels = (): string[] =>
      Array.from(document.querySelectorAll('[role="menuitem"]')).map((item) =>
        (item.textContent ?? "").replace("F2", "")
      );
    expect(labels()).toEqual([
      "Open",
      "Show in Finder",
      "Copy path",
      "Copy relative path",
      "New file…",
      "New folder…",
      "Rename…",
      "Duplicate",
      "Delete…"
    ]);
    view.unmount();

    const read = panel({ ...writable, access: "read" });
    render(<WorkingFolderPanel {...read.props} />);
    expect(await screen.findByLabelText("Read-only")).toBeDefined();
    fireEvent.contextMenu(await row("todo.md"));
    expect(labels()).toEqual(["Open", "Show in Finder", "Copy path", "Copy relative path"]);
  });

  it("undoes a delete through the checkpoint path the runtime returned", async () => {
    const { props, runtime } = panel(writable);
    render(<WorkingFolderPanel {...props} />);
    const old = await row("old.md");
    old.focus();
    fireEvent.keyDown(old, { key: "Delete" });
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" })
    );
    const toast = await screen.findByText("Deleted old.md");
    expect(runtime.executeRaw).toHaveBeenCalledWith("workspaceFileOperation", {
      op: "delete",
      path: "old.md",
      root: "working-folder"
    });
    fireEvent.click(
      within(toast.parentElement as HTMLElement).getByRole("button", { name: "Undo" })
    );
    await waitFor(() =>
      expect(props.onUndoOperation).toHaveBeenCalledWith("run-9", `${ROOT}/old.md`)
    );
  });

  it("expands to, selects and flashes a file that appears while the tab is open", async () => {
    const folder: FakeFolder = {
      ...writable,
      paths: [...writable.paths],
      changes: [...writable.changes]
    };
    const { props } = panel(folder);
    const view = render(<WorkingFolderPanel {...props} />);
    await row("todo.md");
    folder.paths.push("docs/deep/", "docs/deep/new.md");
    folder.changes.push({
      path: "docs/deep/new.md",
      change: "created",
      runId: "r4",
      undoPath: `${ROOT}/docs/deep/new.md`
    });
    view.rerender(<WorkingFolderPanel {...props} filesRevision={1} />);
    const fresh = await row("docs/deep/new.md");
    await waitFor(() => expect(fresh.getAttribute("aria-selected")).toBe("true"));
    expect((await row("docs")).getAttribute("aria-expanded")).toBe("true");
    expect(fresh.style.background).not.toBe("");
  });

  it("is quiet about a change that was already there when the tab opened", async () => {
    const { props } = panel(writable);
    render(<WorkingFolderPanel {...props} />);
    await row("todo.md");
    expect((await row("todo.md")).getAttribute("aria-selected")).toBe("false");
  });

  it("calls the folder picker from the header's Change folder action", async () => {
    const { props } = panel(writable);
    render(<WorkingFolderPanel {...props} />);
    await row("todo.md");
    fireEvent.click(screen.getByRole("button", { name: "Change folder…" }));
    expect(props.onChangeFolder).toHaveBeenCalledTimes(1);
  });

  it("says so when the runtime reports no folder", async () => {
    const { props, runtime } = panel(writable);
    runtime.executeRaw.mockImplementation(async () => ({
      kind: "ok" as const,
      id: "1",
      result: { success: true }
    }));
    render(<WorkingFolderPanel {...props} />);
    expect(await screen.findByText("No working folder")).toBeDefined();
  });

  describe("drag into the composer", () => {
    /** A taker like the composer card, and what the tree reports to it. */
    function taker() {
      const card = document.createElement("div");
      card.setAttribute(FOLDER_REFERENCE_TARGET, "composer");
      document.body.appendChild(card);
      const reported: FolderReferenceDrag[] = [];
      const stop = onFolderReferenceDrag((drag) => reported.push(drag));
      return { card, reported, stop: () => (stop(), card.remove()) };
    }

    /** A press on `from` that travels onto `to` and is released there, as a browser reports it. */
    function dragOnto(from: Element, to: Element): void {
      fireEvent.pointerDown(from, { button: 0, isPrimary: true, clientX: 10, clientY: 10 });
      fireEvent.pointerMove(to, { clientX: 300, clientY: 60 });
      fireEvent.pointerUp(to, { clientX: 300, clientY: 60 });
      fireEvent.click(to);
    }

    it("hands a row dragged onto the composer over as its folder-relative path", async () => {
      const { props } = panel(writable);
      render(<WorkingFolderPanel {...props} />);
      fireEvent.click(await row("docs"));
      const { card, reported, stop } = taker();
      dragOnto(await row("docs/plan.md"), card);
      expect(reported).toContainEqual({ kind: "over", target: "composer" });
      expect(reported).toContainEqual({ kind: "drop", target: "composer", path: "docs/plan.md" });
      expect(reported).toContainEqual({ kind: "over", target: null });
      reported.length = 0;
      dragOnto(await row("docs"), card);
      expect(reported).toContainEqual({ kind: "drop", target: "composer", path: "docs" });
      stop();
    });

    it("lets a read-only folder's rows drag as references, never as moves", async () => {
      const { props, runtime } = panel({ ...writable, access: "read" });
      render(<WorkingFolderPanel {...props} />);
      const todo = await row("todo.md");
      const docs = await row("docs");
      const { card, reported, stop } = taker();
      dragOnto(todo, card);
      expect(reported).toContainEqual({ kind: "drop", target: "composer", path: "todo.md" });
      dragOnto(todo, docs);
      expect(runtime.executeRaw.mock.calls.some(([m]) => m === "workspaceFileOperation")).toBe(
        false
      );
      stop();
    });
  });

  describe("live file target", () => {
    const live = (path: string, action: "read" | "write" = "read") => [
      { path: `${ROOT}/${path}`, action }
    ];

    it("pulses the row of the file Mokun reads and rolls a quiet dot up to its folders", async () => {
      const { props } = panel(writable);
      render(<WorkingFolderPanel {...props} liveTargets={live("docs/plan.md")} />);
      const docs = await row("docs");
      expect(
        within(docs).getByLabelText("Mokun is working on a file in this folder")
      ).toBeDefined();
      expect(within(docs).queryByLabelText("Mokun is reading this file")).toBeNull();
      fireEvent.click(docs);
      const plan = await row("docs/plan.md");
      const dot = within(plan).getByLabelText("Mokun is reading this file");
      expect(dot.className).toContain("cx-pulse");
      // Next to the "new" mark, not instead of it.
      expect(within(plan).getByTitle("Created in this chat")).toBeDefined();
      expect(within(await row("docs/draft.md")).queryByRole("img")).toBeNull();
      expect(within(await row("todo.md")).queryByRole("img")).toBeNull();
    });

    it("says writing for a write and ignores targets outside the folder", async () => {
      const { props } = panel(writable);
      const view = render(<WorkingFolderPanel {...props} liveTargets={live("todo.md", "write")} />);
      expect(
        within(await row("todo.md")).getByLabelText("Mokun is writing this file")
      ).toBeDefined();
      view.rerender(
        <WorkingFolderPanel
          {...props}
          liveTargets={[{ path: "/Users/me/elsewhere/todo.md", action: "write" }]}
        />
      );
      await waitFor(() =>
        expect(within(screen.getByRole("tree")).queryAllByRole("img")).toEqual([])
      );
    });

    it("does not expand the tree to a live file", async () => {
      const { props } = panel(writable);
      render(<WorkingFolderPanel {...props} liveTargets={live("docs/plan.md")} />);
      expect((await row("docs")).getAttribute("aria-expanded")).toBe("false");
      expect(screen.queryByRole("treeitem", { name: "docs/plan.md" })).toBeNull();
    });
  });
});
