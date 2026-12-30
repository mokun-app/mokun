// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ExplorerPanel, type ExplorerPanelProps } from "./ExplorerPanel.js";
import { createWorkspaceFileEvents } from "../../domain/workspace-file-events.js";

type Node = { path: string; name: string; isDirectory: boolean };

function workspace(paths: string[]) {
  const nodes: Node[] = paths.map((raw) => {
    const path = raw.replace(/\/$/, "");
    return { path, name: path.split("/").pop() ?? path, isDirectory: raw.endsWith("/") };
  });
  const listDir = vi.fn(async (path: string, options?: { depth?: number }) => {
    const depth = options?.depth ?? 1;
    const prefix = path ? `${path}/` : "";
    return {
      entries: nodes.filter(
        (node) =>
          node.path.startsWith(prefix) && node.path.slice(prefix.length).split("/").length <= depth
      ),
      truncated: false
    };
  });
  return { nodes, listDir };
}

function renderExplorer(overrides: Partial<ExplorerPanelProps> = {}, paths?: string[]) {
  const ws = workspace(
    paths ?? [
      ".mokun/",
      "src/",
      "src/app.ts",
      "src/lib/",
      "src/lib/util.ts",
      "Plan.MD",
      ".DS_Store"
    ]
  );
  const props: ExplorerPanelProps = {
    mode: "light",
    workspaceRoot: "/Users/me/raytracing",
    listDir: ws.listDir,
    searchFiles: vi.fn(async () => []),
    gitStatus: {},
    onOpenFile: vi.fn(),
    ...overrides
  };
  const view = render(<ExplorerPanel {...props} />);
  return { ...ws, props, view };
}

const row = (path: string) => screen.findByRole("treeitem", { name: path });

afterEach(() => {
  vi.unstubAllGlobals();
});

/** jsdom under recent Node has no `localStorage`; stub a per-test store. */
function stubStorage(): void {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    clear: () => data.clear()
  });
}

describe("ExplorerPanel", () => {
  it("renders the Swift explorer: sorted tree, git decorations", async () => {
    const { props } = renderExplorer({ gitStatus: { "src/lib/util.ts": " M" } });
    expect(screen.getByText("raytracing")).toBeDefined();
    const items = (await screen.findAllByRole("treeitem")).map((el) =>
      el.getAttribute("aria-label")
    );
    // Folders first, OS litter hidden.
    expect(items).toEqual([".mokun", "src", "Plan.MD"]);
    expect(within(await row("src")).getByLabelText("Contains changes")).toBeDefined();
    fireEvent.click(await row("src"));
    fireEvent.click(await row("src/app.ts"));
    expect(props.onOpenFile).toHaveBeenCalledWith("src/app.ts", { pinned: false });
    fireEvent.doubleClick(await row("src/app.ts"));
    expect(props.onOpenFile).toHaveBeenLastCalledWith("src/app.ts", { pinned: true });
    fireEvent.click(await row("src/lib"));
    expect(within(await row("src/lib/util.ts")).getByText("M")).toBeDefined();
    expect((await row("src/lib")).getAttribute("aria-level")).toBe("2");
  });

  it("keeps a root listing that fails once on 'scanning' instead of 'could not read'", async () => {
    const ws = workspace(["src/"]);
    let calls = 0;
    const listDir = vi.fn(async (path: string, options?: { depth?: number }) => {
      calls += 1;
      if (calls === 1) throw new Error("runtime not ready");
      return ws.listDir(path, options);
    });
    renderExplorer({ listDir });
    await waitFor(() => expect(listDir).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Could not read project")).toBeNull();
    expect(await screen.findByRole("treeitem", { name: "src" }, { timeout: 4000 })).toBeDefined();
  });

  it("navigates like a WAI-ARIA tree with type-ahead", async () => {
    const { props } = renderExplorer();
    const first = await row(".mokun");
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowDown" });
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("src"));
    fireEvent.keyDown(document.activeElement as Element, { key: "ArrowRight" });
    await row("src/app.ts");
    expect((await row("src")).getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(document.activeElement as Element, { key: "ArrowRight" });
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("src/lib"));
    fireEvent.keyDown(document.activeElement as Element, { key: "a" });
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("aria-label")).toBe("src/app.ts")
    );
    fireEvent.keyDown(document.activeElement as Element, { key: "Enter" });
    expect(props.onOpenFile).toHaveBeenCalledWith("src/app.ts", { pinned: true });
    fireEvent.keyDown(document.activeElement as Element, { key: " " });
    expect(props.onOpenFile).toHaveBeenLastCalledWith("src/app.ts", { pinned: false });
    fireEvent.keyDown(document.activeElement as Element, { key: "ArrowLeft" });
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("src"));
    fireEvent.keyDown(document.activeElement as Element, { key: "ArrowLeft" });
    await waitFor(() => expect(screen.queryByRole("treeitem", { name: "src/app.ts" })).toBeNull());
  });

  it("filters through the runtime fuzzy search with highlighted matches", async () => {
    const searchFiles = vi.fn(async () => [
      { path: "src/app.ts", positions: [4, 5, 6] },
      { path: "src/lib/util.ts", positions: [0] }
    ]);
    const { props } = renderExplorer({ searchFiles });
    await row("src");
    const field = screen.getByLabelText("Filter files");
    fireEvent.change(field, { target: { value: "app" } });
    const results = await screen.findByRole("tree", { name: "Matching files" });
    expect(searchFiles).toHaveBeenCalledWith("app", 200);
    const hit = within(results).getByRole("treeitem", { name: "src/app.ts" });
    expect(hit.querySelector("mark")?.textContent).toBe("app");
    fireEvent.keyDown(field, { key: "ArrowDown" });
    await waitFor(() => expect(document.activeElement).toBe(hit));
    fireEvent.keyDown(field, { key: "Enter" });
    expect(props.onOpenFile).toHaveBeenLastCalledWith("src/app.ts", { pinned: true });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(await screen.findByRole("tree", { name: "Project files" })).toBeDefined();
  });

  it("offers the full row menu with native actions on absolute paths", async () => {
    const onOpenExternal = vi.fn();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderExplorer({
      workspaceRoot: "/Users/me/raytracing/",
      onOpenExternal,
      onReveal: vi.fn(),
      revealLabel: "Show in Explorer",
      fileOperation: vi.fn()
    });
    fireEvent.contextMenu(await row("Plan.MD"), { clientX: 40, clientY: 60 });
    const menu = screen.getByRole("menu", { name: "Actions for Plan.MD" });
    expect(
      Array.from(menu.querySelectorAll('[role="menuitem"]')).map((item) => item.textContent)
    ).toEqual([
      "New file…",
      "New folder…",
      "Open",
      "Open in external app",
      "Show in Explorer",
      "Mention in chat",
      "Copy path",
      "Copy relative path",
      "Rename…F2",
      "Duplicate",
      "Delete…"
    ]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Open in external app" }));
    expect(onOpenExternal).toHaveBeenCalledWith("/Users/me/raytracing/Plan.MD");
    fireEvent.contextMenu(await row("Plan.MD"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy relative path" }));
    expect(writeText).toHaveBeenCalledWith("Plan.MD");
  });

  it("creates files inline, opens them and offers undo", async () => {
    const fileEvents = createWorkspaceFileEvents();
    const events = vi.fn();
    fileEvents.subscribe(events);
    const fileOperation = vi.fn(async (_op: string, path: string) => ({
      ok: true as const,
      path,
      runId: "run-1"
    }));
    const onUndoOperation = vi.fn(async () => true);
    const { props, nodes } = renderExplorer({ fileOperation, onUndoOperation, fileEvents });
    fireEvent.click(await row("src"));
    await row("src/app.ts");
    fireEvent.click(screen.getByRole("button", { name: "New file…" }));
    const input = await screen.findByRole("textbox", { name: "New file name" });
    fireEvent.change(input, { target: { value: "app.ts" } });
    expect((await screen.findByRole("alert")).textContent).toMatch(/already exists/);
    fireEvent.change(input, { target: { value: "new.ts" } });
    nodes.push({ path: "src/new.ts", name: "new.ts", isDirectory: false });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() =>
      expect(fileOperation).toHaveBeenCalledWith("createFile", "src/new.ts", { content: "" })
    );
    await waitFor(() =>
      expect(props.onOpenFile).toHaveBeenCalledWith("src/new.ts", { pinned: true })
    );
    expect(events).toHaveBeenCalledWith({
      kind: "created",
      path: "src/new.ts",
      isDirectory: false
    });
    const toast = await screen.findByText("Created new.ts");
    fireEvent.click(
      within(toast.parentElement as HTMLElement).getByRole("button", { name: "Undo" })
    );
    await waitFor(() => expect(onUndoOperation).toHaveBeenCalledWith("run-1", "src/new.ts"));
    await waitFor(() =>
      expect(events).toHaveBeenLastCalledWith({ kind: "deleted", path: "src/new.ts" })
    );
  });

  it("asks the Open in Design dialog for an HTML row, and for no source file", async () => {
    const onOpenInDesign = vi.fn<(seedPage: string) => void>();
    renderExplorer({ onOpenInDesign }, ["mockups/", "mockups/index.html", "src/", "src/app.ts"]);
    fireEvent.click(await row("mockups"));
    fireEvent.contextMenu(await row("mockups/index.html"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Open in Design" }));
    expect(onOpenInDesign).toHaveBeenCalledWith("mockups/index.html");
    fireEvent.contextMenu(await row("src"));
    expect(screen.queryByRole("menuitem", { name: "Open in Design" })).toBeNull();
  });

  it("pins an HTML row in the Canvas by its absolute path, and never a source file", async () => {
    const onOpenInCanvas = vi.fn();
    renderExplorer({ onOpenInCanvas }, [
      ".mokun/",
      ".mokun/mockups/",
      ".mokun/mockups/home.html",
      "src/",
      "src/app.ts"
    ]);
    fireEvent.click(await row(".mokun"));
    fireEvent.click(await row(".mokun/mockups"));
    fireEvent.contextMenu(await row(".mokun/mockups/home.html"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Open in Canvas" }));
    expect(onOpenInCanvas).toHaveBeenCalledWith("/Users/me/raytracing/.mokun/mockups/home.html");
    fireEvent.contextMenu(await row("src"));
    expect(screen.queryByRole("menuitem", { name: "Open in Canvas" })).toBeNull();
  });

  it("offers no Open in Design without a code runtime to ask", async () => {
    renderExplorer({}, ["index.html"]);
    fireEvent.contextMenu(await row("index.html"));
    expect(screen.queryByRole("menuitem", { name: "Open in Design" })).toBeNull();
  });

  it("renames with F2 and deletes with confirmation", async () => {
    const fileEvents = createWorkspaceFileEvents();
    const events = vi.fn();
    fileEvents.subscribe(events);
    const fileOperation = vi.fn(
      async (_op: string, path: string, extra?: { newPath?: string }) => ({
        ok: true as const,
        path: extra?.newPath ?? path,
        runId: "run-2"
      })
    );
    renderExplorer({ fileOperation, fileEvents, onUndoOperation: vi.fn(async () => true) });
    const plan = await row("Plan.MD");
    plan.focus();
    fireEvent.keyDown(plan, { key: "F2" });
    const input = (await screen.findByRole("textbox", {
      name: "Rename Plan.MD"
    })) as HTMLInputElement;
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 4]);
    fireEvent.change(input, { target: { value: "Roadmap.md" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() =>
      expect(fileOperation).toHaveBeenCalledWith("rename", "Plan.MD", { newPath: "Roadmap.md" })
    );
    expect(events).toHaveBeenCalledWith({ kind: "renamed", from: "Plan.MD", to: "Roadmap.md" });

    const src = await row("src");
    src.focus();
    fireEvent.keyDown(src, { key: "Delete" });
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("Delete “src”?");
    expect(dialog.textContent).toContain("undo");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(fileOperation).toHaveBeenCalledWith("delete", "src", undefined));
    expect(events).toHaveBeenLastCalledWith({ kind: "deleted", path: "src" });
    expect(await screen.findByText("Deleted src")).toBeDefined();
  });

  it("moves entries by drag and drop, refusing a folder into itself", async () => {
    const fileOperation = vi.fn(
      async (_op: string, path: string, extra?: { newPath?: string }) => ({
        ok: true as const,
        path: extra?.newPath ?? path,
        runId: null
      })
    );
    renderExplorer({ fileOperation });
    const plan = await row("Plan.MD");
    const src = await row("src");
    fireEvent.pointerDown(plan, { button: 0, isPrimary: true, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(src, { clientX: 10, clientY: 60 });
    expect(src.style.background).not.toBe("");
    fireEvent.pointerUp(src, { clientX: 10, clientY: 60 });
    fireEvent.click(src);
    await waitFor(() =>
      expect(fileOperation).toHaveBeenCalledWith("rename", "Plan.MD", { newPath: "src/Plan.MD" })
    );
    fireEvent.pointerDown(src, { button: 0, isPrimary: true, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(src, { clientX: 10, clientY: 60 });
    fireEvent.pointerUp(src, { clientX: 10, clientY: 60 });
    fireEvent.click(src);
    expect(fileOperation).toHaveBeenCalledTimes(1);
  });

  it("refreshes live, remembers expansion and reveals the editor's file", async () => {
    stubStorage();
    const first = renderExplorer();
    fireEvent.click(await row("src"));
    await row("src/app.ts");
    first.nodes.push({ path: "src/fresh.ts", name: "fresh.ts", isDirectory: false });
    first.view.rerender(<ExplorerPanel {...first.props} filesRevision={1} />);
    expect(await row("src/fresh.ts")).toBeDefined();
    first.view.unmount();

    // Expansion persisted per workspace root.
    const again = renderExplorer();
    expect(await row("src/app.ts")).toBeDefined();
    again.view.unmount();
    localStorage.clear();

    const second = renderExplorer();
    await row("src");
    second.view.rerender(<ExplorerPanel {...second.props} activePath="src/lib/util.ts" />);
    const active = await row("src/lib/util.ts");
    expect(active.getAttribute("aria-selected")).toBe("true");
  });
});

describe("search in file contents", () => {
  const color = {
    path: "src/lib/color.ts",
    matches: [{ line: 12, text: "blend(a, b)", positions: [0, 1, 2, 3, 4] }]
  };

  it("lists the matching lines by file and opens the file at the line", async () => {
    const searchText = vi.fn(async () => ({ files: [color], matchCount: 1, truncated: false }));
    const { props } = renderExplorer({ searchText });
    fireEvent.change(screen.getByLabelText("Filter files"), { target: { value: " blend " } });
    fireEvent.click(screen.getByRole("radio", { name: "File contents" }));
    expect(await screen.findByText("1 match in 1 file")).toBeDefined();
    expect(searchText).toHaveBeenCalledWith("blend");
    fireEvent.click(screen.getByRole("button", { name: "color.ts, line 12: blend(a, b)" }));
    expect(props.onOpenFile).toHaveBeenCalledWith("src/lib/color.ts", {
      pinned: true,
      reveal: { line: 12 }
    });
  });

  it("says that more lines match, that none do, and why a search failed", async () => {
    const searchText = vi
      .fn()
      .mockResolvedValueOnce({ files: [color], matchCount: 500, truncated: true })
      .mockResolvedValueOnce({ files: [], matchCount: 0, truncated: false })
      .mockRejectedValueOnce(new Error("the folder is gone"));
    renderExplorer({ searchText });
    const type = (value: string) =>
      fireEvent.change(screen.getByRole("searchbox"), { target: { value } });
    type("b");
    fireEvent.click(screen.getByRole("radio", { name: "File contents" }));
    expect(await screen.findByText("The first 500 matches, in 1 file")).toBeDefined();
    type("bz");
    expect(await screen.findByText("No matches")).toBeDefined();
    type("bzz");
    expect(await screen.findByText("the folder is gone")).toBeDefined();
  });

  it("puts the keyboard into the filter field when the search scope is chosen", () => {
    renderExplorer({ searchText: async () => ({ files: [], matchCount: 0, truncated: false }) });
    for (const name of ["File contents", "File names"]) {
      fireEvent.click(screen.getByRole("radio", { name }));
      expect(document.activeElement?.id).toBe("explorer-filter");
    }
  });
});
