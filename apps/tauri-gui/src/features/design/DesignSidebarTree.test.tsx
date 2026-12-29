// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ChatProjectSummary, SessionSummary } from "../../application/session-store.js";
import type { DesignFolderView } from "../../domain/design-folder.js";
import { Sidebar } from "../shell/Sidebar.js";
import { buildDesignSidebarModel, designSidebarHeader } from "./design-folder-tree.js";
import {
  DesignSidebarTree,
  type DesignSidebar,
  type DesignSidebarChats
} from "./DesignSidebarTree.js";

const folder = (
  id: string,
  name: string,
  over: Partial<DesignFolderView> = {}
): DesignFolderView => ({
  id,
  name,
  createdAt: 1,
  updatedAt: 1,
  readOnlyPathCount: 0,
  documentCount: 0,
  ...over
});

const design = (id: string, name: string, folderId?: string): ChatProjectSummary => ({
  id,
  name,
  workspaceRoot: `/x/${id}`,
  design: { outputType: "website", ...(folderId ? { folderId } : {}) }
});

const FOLDERS = [folder("f1", "Brand X", { pinned: true }), folder("f2", "Campaign")];
const DESIGNS = [
  design("a", "Landing", "f1"),
  design("b", "Pitch deck", "f1"),
  design("c", "Onboarding", "f2"),
  design("d", "KPI board")
];

function sidebar(over: Partial<DesignSidebar> = {}): DesignSidebar {
  const model = buildDesignSidebarModel(FOLDERS, DESIGNS);
  const pack = { available: true, outputTypes: [], templates: [], designSystems: [] };
  return {
    projects: DESIGNS,
    project: null,
    model,
    header: designSidebarHeader(model, null, pack),
    covers: {},
    caption: () => "Website",
    typeIcon: () => "globe",
    expanded: new Set(["f1"]),
    setFolderExpanded: vi.fn(),
    chatsReady: true,
    allChats: { sessions: [], activity: {} },
    onOpen: vi.fn(),
    onMenu: vi.fn(),
    onRenameDesign: vi.fn(),
    onNewDesign: vi.fn(),
    onNewFolder: vi.fn(),
    onFolderMenu: vi.fn(),
    onRenameFolder: vi.fn(),
    onMoveDesign: vi.fn(),
    ...over
  };
}

const chat = (id: string, title: string, over: Partial<SessionSummary> = {}): SessionSummary =>
  ({ id, title, updatedAt: Date.now() - 12 * 60_000, ...over }) as SessionSummary;

function chats(over: Partial<DesignSidebarChats> = {}): DesignSidebarChats {
  return {
    sessions: [],
    selectedSessionId: null,
    statusOf: () => null,
    onSelect: vi.fn(),
    onCreate: vi.fn(),
    onRename: vi.fn(),
    onPin: vi.fn(),
    onArchive: vi.fn(),
    onDelete: vi.fn(),
    ...over
  };
}

function renderTree(design: DesignSidebar, c: DesignSidebarChats = chats()) {
  return render(<DesignSidebarTree mode="light" design={design} chats={c} />);
}

/** A press on `from` that travels onto `to` and is released there, as a browser reports it. */
function dragOnto(from: Element, to: Element): void {
  fireEvent.pointerDown(from, { button: 0, isPrimary: true, clientX: 10, clientY: 10 });
  fireEvent.pointerMove(to, { clientX: 10, clientY: 60 });
  fireEvent.pointerUp(to, { clientX: 10, clientY: 60 });
  // The browser follows a release with a click on the row under it.
  fireEvent.click(to);
}

describe("DesignSidebarTree", () => {
  it("lets every row's text column shrink so a narrow sidebar truncates instead of overflowing", () => {
    renderTree(sidebar());
    const row = screen.getByRole("button", { name: "Landing, Website" });
    const column = row.querySelector<HTMLElement>("span[style*='grid']");
    expect(column?.style.minWidth).toBe("0px");
    expect(column?.style.gridTemplateColumns).toBe("minmax(0px, 1fr)");
    for (const text of Array.from(column?.children ?? []) as HTMLElement[]) {
      expect(text.style.overflow).toBe("hidden");
      expect(text.style.textOverflow).toBe("ellipsis");
    }
  });

  it("shows the folders with a count, their designs when open, and the loose designs after", () => {
    renderTree(sidebar());
    const folders = screen.getByRole("list", { name: "Projects" });
    expect(within(folders).getByRole("button", { name: "Brand X, 2 designs" })).toBeTruthy();
    expect(within(folders).getByRole("button", { name: "Campaign, 1 design" })).toBeTruthy();
    // Brand X is open, Campaign closed.
    expect(screen.getByRole("button", { name: "Landing, Website" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Onboarding, Website" })).toBeNull();
    const loose = screen.getByRole("region", { name: "Loose designs" });
    expect(within(loose).getByRole("button", { name: "KPI board, Website" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Brand X, 2 designs" }).getAttribute("aria-expanded")
    ).toBe("true");
    expect(
      screen.getByRole("button", { name: "Campaign, 1 design" }).getAttribute("aria-expanded")
    ).toBe("false");
  });

  it("toggles a folder by click and by arrow keys, and opens a design", () => {
    const design = sidebar();
    renderTree(design);
    fireEvent.click(screen.getByRole("button", { name: "Campaign, 1 design" }));
    expect(design.setFolderExpanded).toHaveBeenCalledWith("f2");
    fireEvent.keyDown(screen.getByRole("button", { name: "Campaign, 1 design" }), {
      key: "ArrowRight"
    });
    expect(design.setFolderExpanded).toHaveBeenCalledWith("f2", true);
    fireEvent.keyDown(screen.getByRole("button", { name: "Brand X, 2 designs" }), {
      key: "ArrowLeft"
    });
    expect(design.setFolderExpanded).toHaveBeenCalledWith("f1", false);
    fireEvent.click(screen.getByRole("button", { name: "KPI board, Website" }));
    expect(design.onOpen).toHaveBeenCalledWith("d");
  });

  it("moves focus between rows with the arrow keys", () => {
    renderTree(sidebar());
    const first = screen.getByRole("button", { name: "Brand X, 2 designs" });
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Landing, Website" }));
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowUp" });
    expect(document.activeElement).toBe(first);
  });

  it("starts a design in a folder from the hover button and in none from the top row", () => {
    const design = sidebar();
    renderTree(design);
    fireEvent.mouseEnter(screen.getByRole("button", { name: "Brand X, 2 designs" }));
    fireEvent.click(screen.getByRole("button", { name: "New design in Brand X" }));
    expect(design.onNewDesign).toHaveBeenCalledWith("f1");
    fireEvent.click(screen.getAllByRole("button", { name: "New design" }).at(-1)!);
    expect(design.onNewDesign).toHaveBeenLastCalledWith(null);
  });

  it("opens menus by right click and Shift+F10, and renames with F2", () => {
    const design = sidebar();
    renderTree(design);
    const brand = screen.getByRole("button", { name: "Brand X, 2 designs" });
    fireEvent.contextMenu(brand, { clientX: 20, clientY: 30 });
    expect(design.onFolderMenu).toHaveBeenCalledWith(FOLDERS[0], 20, 30);
    fireEvent.keyDown(brand, { key: "F10", shiftKey: true });
    expect(design.onFolderMenu).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(brand, { key: "F2" });
    expect(design.onRenameFolder).toHaveBeenCalledWith(FOLDERS[0]);
    const landing = screen.getByRole("button", { name: "Landing, Website" });
    fireEvent.keyDown(landing, { key: "ContextMenu" });
    expect(design.onMenu).toHaveBeenCalledWith(DESIGNS[0], expect.any(Number), expect.any(Number));
    fireEvent.keyDown(landing, { key: "F2" });
    expect(design.onRenameDesign).toHaveBeenCalledWith(DESIGNS[0]);
  });

  it("marks the open design and unfolds its chats with a New chat row", () => {
    const c = chats({
      sessions: [chat("s1", "Hero überarbeiten"), chat("s2", "Archived one", { archivedAt: 5 })],
      selectedSessionId: "s1",
      statusOf: (id) => (id === "s1" ? "running" : null)
    });
    renderTree(sidebar({ project: DESIGNS[0] ?? null }), c);
    expect(
      screen.getByRole("button", { name: "Landing, Website" }).getAttribute("aria-current")
    ).toBe("page");
    const list = screen.getByRole("list", { name: "Chats of Landing" });
    const row = within(list).getByRole("button", { name: "Hero überarbeiten" });
    expect(row.getAttribute("aria-current")).toBe("true");
    expect(within(list).queryByText("Archived one")).toBeNull();
    // The design's own row wears the roll-up of its chats.
    expect(
      within(screen.getByRole("button", { name: "Landing, Website" })).getByRole("status")
    ).toBeTruthy();
    fireEvent.click(within(list).getByRole("button", { name: "New chat" }));
    expect(c.onCreate).toHaveBeenCalled();
    fireEvent.click(row);
    expect(c.onSelect).toHaveBeenCalledWith("s1");
  });

  it("shows no chats while the runtime still serves another folder", () => {
    renderTree(
      sidebar({ project: DESIGNS[0] ?? null, chatsReady: false }),
      chats({
        sessions: [chat("foreign", "A foreign chat")]
      })
    );
    expect(screen.queryByText("A foreign chat")).toBeNull();
  });

  it("renames, pins and deletes a chat from its menu", () => {
    const c = chats({ sessions: [chat("s1", "Colors")] });
    renderTree(sidebar({ project: DESIGNS[0] ?? null }), c);
    const row = screen.getByRole("button", { name: "Colors" });
    fireEvent.contextMenu(row, { clientX: 5, clientY: 5 });
    fireEvent.click(screen.getByRole("menuitem", { name: /^Pin/ }));
    expect(c.onPin).toHaveBeenCalledWith("s1", true);
    fireEvent.keyDown(screen.getByRole("button", { name: "Colors" }), { key: "F2" });
    const input = screen.getByLabelText("Session title");
    fireEvent.change(input, { target: { value: "Palette" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(c.onRename).toHaveBeenCalledWith("s1", "Palette");
    fireEvent.keyDown(screen.getByRole("button", { name: "Colors" }), { key: "Delete" });
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(c.onDelete).toHaveBeenCalledWith("s1");
  });

  it("says so when there is nothing yet, and offers a new design in an empty folder", () => {
    const empty = sidebar({
      model: buildDesignSidebarModel([], []),
      projects: []
    });
    const { unmount } = renderTree(empty);
    // Nothing to list: the "New design" row above is the one action, so the tree adds nothing.
    expect(screen.queryByText(/No designs yet/)).toBeNull();
    expect(document.querySelector(".cx-quiet-row")).toBeNull();
    unmount();
    const model = buildDesignSidebarModel([folder("f9", "Empty")], []);
    const open = sidebar({ model, expanded: new Set(["f9"]) });
    renderTree(open);
    // An empty folder offers its one quiet action instead of a sentence.
    expect(screen.queryByText("No designs yet")).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "New design" }).at(-1)!);
    expect(open.onNewDesign).toHaveBeenCalledWith("f9");
  });

  it("moves a design by dragging it onto a folder or the loose section", () => {
    const design = sidebar();
    renderTree(design);
    dragOnto(
      screen.getByRole("button", { name: "KPI board, Website" }),
      screen.getByRole("button", { name: "Campaign, 1 design" })
    );
    expect(design.onMoveDesign).toHaveBeenCalledWith("d", "f2");

    dragOnto(
      screen.getByRole("button", { name: "Landing, Website" }),
      screen.getByRole("region", { name: "Loose designs" })
    );
    expect(design.onMoveDesign).toHaveBeenLastCalledWith("a", null);
  });

  it("does not move a design onto the folder it is already in", () => {
    const design = sidebar();
    renderTree(design);
    dragOnto(
      screen.getByRole("button", { name: "Landing, Website" }),
      screen.getByRole("button", { name: "Brand X, 2 designs" })
    );
    expect(design.onMoveDesign).not.toHaveBeenCalled();
  });

  it("takes the session list's place in the sidebar, whatever chats the runtime lists", () => {
    render(
      <Sidebar
        mode="light"
        workspaceName="Designs"
        sessions={[{ id: "s1", title: "Foreign chat" } as never]}
        selectedSessionId={null}
        onSelectSession={() => {}}
        onRenameSession={() => {}}
        onDeleteSession={() => {}}
        onCreateSession={() => {}}
        onOpenSettings={() => {}}
        onOpenCustomize={() => {}}
        activeModal={null}
        body={<DesignSidebarTree mode="light" design={sidebar()} chats={chats()} />}
      />
    );
    expect(screen.getByRole("list", { name: "Projects" })).toBeTruthy();
    expect(screen.queryByText("Foreign chat")).toBeNull();
    expect(screen.queryByRole("button", { name: "New chat" })).toBeNull();
  });
});
