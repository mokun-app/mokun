// @vitest-environment jsdom
import { activityFixture } from "../../test/fixtures/session-activity.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { SessionMoveOutcome } from "../../application/session-move.js";
import type { SessionSummary } from "../../application/session-store.js";
import { SessionList, type SessionListProps } from "./SessionList.js";
import type { ChatTreeConfig } from "./ChatProjectTree.js";

const NOW = Date.now();
const shared = {
  id: "default-chat",
  name: "Mokun Chat",
  workspaceRoot: "/d/chat",
  isSharedChatSpace: true
};
const garden = { id: "garden", name: "Garden", workspaceRoot: "/d/garden" };
const kitchen = { id: "kitchen", name: "Kitchen", workspaceRoot: "/d/kitchen", pinned: true };

function chat(id: string, projectId: string, extra: Partial<SessionSummary> = {}): SessionSummary {
  return { id, title: `Chat ${id}`, updatedAt: NOW - 1000, projectId, ...extra };
}

function config(overrides: Partial<ChatTreeConfig> = {}): ChatTreeConfig {
  return {
    projects: [shared, kitchen, garden],
    onNewProject: vi.fn(),
    onOpenProject: vi.fn(),
    openProjectId: null,
    onNewChatIn: vi.fn(),
    onNewAutomationIn: vi.fn(),
    onStartChatIn: vi.fn(async () => {}),
    onOpenProjectSettings: vi.fn(),
    onTogglePin: vi.fn(),
    onReorderProjects: vi.fn(async () => {}),
    onRevealStorage: vi.fn(),
    onCopyStoragePath: vi.fn(),
    onArchiveProject: vi.fn(async () => {}),
    archivedProjectIds: new Set<string>(),
    onDeleteProject: vi.fn(async () => {}),
    moveSession: vi.fn(
      async (): Promise<SessionMoveOutcome> => ({
        kind: "moved",
        result: {
          sessionId: "a",
          projectId: "kitchen",
          projectRoot: "/d/kitchen",
          droppedFolders: [],
          keptFilesLeft: []
        }
      })
    ),
    ...overrides
  };
}

function props(overrides: Partial<SessionListProps> = {}): SessionListProps {
  return {
    mode: "light",
    sessions: [chat("a", "garden"), chat("b", "kitchen"), chat("c", "default-chat")],
    selectedSessionId: "c",
    onSelectSession: () => {},
    onRenameSession: () => {},
    onDeleteSession: () => {},
    chatTree: config(),
    ...overrides
  };
}

beforeEach(() => localStorage.clear());
afterEach(cleanup);

/** A press on `from` that travels to `to` and is released there. */
function dragOnto(from: HTMLElement, to: HTMLElement, hover?: () => void): void {
  fireEvent.pointerDown(from, { button: 0, isPrimary: true, clientX: 10, clientY: 10 });
  fireEvent.pointerMove(to, { clientX: 10, clientY: 60 });
  hover?.();
  fireEvent.pointerUp(to, { clientX: 10, clientY: 60 });
  // The browser follows a release with a click on the row under it.
  fireEvent.click(to);
}

describe("Chat project tree", () => {
  it("lists pinned projects first as disclosure buttons, and the shared chats under Chats", () => {
    render(<SessionList {...props()} />);
    const rows = screen.getAllByRole("button", { name: /^(Kitchen|Garden),/ });
    expect(rows.map((row) => row.getAttribute("data-project-id"))).toEqual(["kitchen", "garden"]);
    expect(screen.getAllByRole("button", { expanded: false })).toHaveLength(2);
    expect(screen.queryByText("Mokun Chat")).toBeNull();
    const chats = screen.getByRole("region", { name: "Chats" });
    expect(within(chats).getByRole("button", { name: /^Chat c,/ })).toBeDefined();
  });

  it("opens and closes a project, and remembers it across a remount", () => {
    const { unmount } = render(<SessionList {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: "Expand Garden" }));
    expect(screen.getByRole("button", { name: /^Chat a,/ })).toBeDefined();
    expect(
      screen.getByRole("button", { name: "Collapse Garden" }).getAttribute("aria-expanded")
    ).toBe("true");
    unmount();
    render(<SessionList {...props()} />);
    expect(screen.getByRole("button", { name: /^Chat a,/ })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Collapse Garden" }));
    expect(screen.queryByRole("button", { name: /^Chat a,/ })).toBeNull();
  });

  it("folds the runs of one automation into one row with the most urgent mark, unfolding in place", () => {
    const runs = [
      chat("r1", "garden", {
        title: "Run one",
        updatedAt: NOW - 3000,
        origin: { agent: "Digest", trigger: "schedule" }
      }),
      chat("r2", "garden", {
        title: "Run two",
        updatedAt: NOW - 2000,
        origin: { agent: "Digest", trigger: "schedule" }
      }),
      chat("a", "garden")
    ];
    const activity = {
      r1: activityFixture({ pendingUserInput: true })
    };
    render(
      <SessionList
        {...props({
          sessions: [...runs, chat("c", "default-chat")],
          activity
        })}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Expand Garden" }));
    const fold = screen.getByRole("button", { name: "Digest · 2 runs" });
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    expect(within(fold).getByRole("status").getAttribute("data-status")).toBe("needsInput");
    expect(screen.queryByRole("button", { name: /^Run one,/ })).toBeNull();
    fireEvent.click(fold);
    expect(screen.getByRole("button", { name: /^Run one,/ })).toBeDefined();
    expect(screen.getByRole("button", { name: /^Run two,/ })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Digest · 2 runs" }));
    expect(screen.queryByRole("button", { name: /^Run one,/ })).toBeNull();
  });

  it("counts the archived projects on the Archive row, not in a row of their own", () => {
    render(
      <SessionList
        {...props({
          chatTree: config({ archivedProjectIds: new Set(["x", "y"]) }),
          onOpenArchive: vi.fn()
        })}
      />
    );
    expect(screen.queryByRole("button", { name: /^Archived projects/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^Archive/ }).textContent).toContain("2");
  });

  it("shows no Archive row when nothing is archived", () => {
    render(<SessionList {...props({ onOpenArchive: vi.fn() })} />);
    expect(screen.queryByRole("button", { name: /^Archive/ })).toBeNull();
  });

  it("shows no chat count on a closed project; the count stays in its spoken label", () => {
    render(
      <SessionList
        {...props({
          chatTree: config({
            projects: [
              { id: "garden", name: "Garden", workspaceRoot: "/d/garden" },
              { id: "empty", name: "Empty", workspaceRoot: "/d/empty" }
            ]
          })
        })}
      />
    );
    const garden = screen.getByRole("button", { name: /^Garden,/ });
    expect(garden.getAttribute("aria-label")).toBe("Garden, 1 chat");
    expect(garden.textContent).not.toMatch(/\d/);
    expect(screen.getByRole("button", { name: /^Empty,/ }).textContent).not.toMatch(/\d/);
  });

  it("opens the open chat's project on its own", () => {
    render(<SessionList {...props({ selectedSessionId: "b" })} />);
    expect(screen.getByRole("button", { name: /^Chat b,/ })).toBeDefined();
  });

  it("speaks how many chats a closed project holds and what needs attention, and says when it is pinned", () => {
    const activity = {
      a: activityFixture({ generating: true, phase: "streaming" })
    };
    render(<SessionList {...props({ activity })} />);
    const kitchenRow = screen.getByRole("button", { name: "Kitchen, 1 chat, Pinned" });
    // One quiet pin at the trailing end, none beside the name.
    expect(within(kitchenRow).getByRole("img", { name: "Pinned" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Garden, 1 chat, 1 running" })).toBeDefined();
  });

  it("cuts the project list at five and offers Show more / Show less", () => {
    const many = Array.from({ length: 7 }, (_, index) => ({
      id: `p${index}`,
      name: `Proj ${index}`,
      workspaceRoot: `/d/p${index}`
    }));
    render(
      <SessionList
        {...props({
          sessions: many.map((project, index) =>
            chat(`s${index}`, project.id, { updatedAt: NOW - index * 1000 })
          ),
          chatTree: config({ projects: [shared, ...many] })
        })}
      />
    );
    expect(screen.queryByRole("button", { name: /^Proj 6,/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show 2 more" }));
    expect(screen.getByRole("button", { name: /^Proj 6,/ })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Show less" }));
    expect(screen.queryByRole("button", { name: /^Proj 6,/ })).toBeNull();
  });

  it("opens a project's home from its name only; the chevron just folds, and the open home is selected", () => {
    const tree = config({ openProjectId: "garden" });
    render(<SessionList {...props({ chatTree: tree })} />);
    fireEvent.click(screen.getByRole("button", { name: "Expand Garden" }));
    expect(tree.onOpenProject).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Garden,/ }));
    expect(tree.onOpenProject).toHaveBeenCalledWith(garden);
    expect(screen.getByRole("button", { name: /^Garden,/ }).getAttribute("aria-current")).toBe(
      "page"
    );
    expect(
      screen.getByRole("button", { name: /^Kitchen,/ }).getAttribute("aria-current")
    ).toBeNull();
  });

  it("keeps the Chats header to its plus: no options menu", () => {
    render(<SessionList {...props({ chatTree: config() })} />);
    expect(screen.queryByRole("button", { name: "Chats actions" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Options…" })).toBeNull();
  });

  it("starts a chat in a project from its row's menu and hover button", () => {
    const tree = config();
    render(<SessionList {...props({ chatTree: tree })} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: /^Garden,/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "New chat in Garden" }));
    expect(tree.onNewChatIn).toHaveBeenCalledWith(garden);
    fireEvent.mouseEnter(screen.getByRole("button", { name: /^Kitchen,/ }).parentElement!);
    fireEvent.click(screen.getByRole("button", { name: "New chat in Kitchen" }));
    expect(tree.onNewChatIn).toHaveBeenLastCalledWith(kitchen);
  });

  it("confirms Delete project… before asking the app", async () => {
    const tree = config();
    render(<SessionList {...props({ chatTree: tree })} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: /^Garden,/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete project…" }));
    expect(tree.onDeleteProject).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete everything" }));
    await waitFor(() => expect(tree.onDeleteProject).toHaveBeenCalledWith(garden));
  });

  it("moves a chat from the sheet, naming a refusal and keeping the sheet open", async () => {
    const moveSession = vi
      .fn<ChatTreeConfig["moveSession"]>()
      .mockResolvedValueOnce({ kind: "refused", text: "This chat is still running." })
      .mockResolvedValueOnce({
        kind: "moved",
        result: {
          sessionId: "c",
          projectId: "garden",
          projectRoot: "/d/garden",
          droppedFolders: [],
          keptFilesLeft: []
        }
      });
    render(<SessionList {...props({ chatTree: config({ moveSession }) })} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: /^Chat c,/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Move to project…" }));
    const dialog = screen.getByRole("dialog", { name: "Move “Chat c” to…" });
    expect(within(dialog).queryByRole("radio", { name: "Chats · no project" })).toBeNull();
    fireEvent.click(within(dialog).getByRole("radio", { name: "Garden" }));
    fireEvent.click(within(dialog).getByRole("checkbox"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Move chat" }));
    await waitFor(() =>
      expect(within(dialog).getByRole("alert").textContent).toContain("This chat is still running.")
    );
    expect(moveSession).toHaveBeenLastCalledWith("c", "garden", true);
    fireEvent.click(within(dialog).getByRole("button", { name: "Move chat" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("offers the shared space as a target without a memory copy", () => {
    render(<SessionList {...props({ selectedSessionId: "a" })} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: /^Chat a,/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Move to project…" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("radio", { name: "Chats · no project" }));
    expect(within(dialog).queryByRole("checkbox")).toBeNull();
  });

  it("moves a dropped chat at once with an Undo that moves it back", async () => {
    const moveSession = vi.fn<ChatTreeConfig["moveSession"]>().mockResolvedValue({
      kind: "moved",
      result: {
        sessionId: "a",
        projectId: "kitchen",
        projectRoot: "/d/kitchen",
        droppedFolders: ["/home/x/data"],
        keptFilesLeft: []
      }
    });
    render(
      <SessionList {...props({ selectedSessionId: "a", chatTree: config({ moveSession }) })} />
    );
    dragOnto(
      screen.getByRole("button", { name: /^Chat a,/ }),
      screen.getByRole("button", { name: /^Kitchen,/ })
    );
    await waitFor(() => expect(moveSession).toHaveBeenCalledWith("a", "kitchen", false));
    await screen.findByText("Moved to Kitchen · Folder access not carried over: data");
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));
    await waitFor(() => expect(moveSession).toHaveBeenLastCalledWith("a", "garden", false));
  });

  it("shows the empty Chats section as a title-only drop target while a chat is held", () => {
    render(
      <SessionList
        {...props({
          sessions: [chat("a", "garden")],
          selectedSessionId: "a",
          chatTree: config()
        })}
      />
    );
    expect(screen.queryByRole("region", { name: "Chats" })).toBeNull();
    const row = screen.getByRole("button", { name: /^Chat a,/ });
    fireEvent.pointerDown(row, { button: 0, isPrimary: true, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(row, { clientX: 10, clientY: 60 });
    const section = screen.getByRole("region", { name: "Chats" });
    expect(within(section).queryByRole("button")).toBeNull();
    fireEvent.pointerUp(row, { clientX: 10, clientY: 60 });
    expect(screen.queryByRole("region", { name: "Chats" })).toBeNull();
  });

  it("does not take a chat dropped on its own project", () => {
    const moveSession = vi.fn<ChatTreeConfig["moveSession"]>();
    render(
      <SessionList {...props({ selectedSessionId: "a", chatTree: config({ moveSession }) })} />
    );
    dragOnto(
      screen.getByRole("button", { name: /^Chat a,/ }),
      screen.getByRole("button", { name: /^Garden,/ })
    );
    expect(moveSession).not.toHaveBeenCalled();
  });

  describe("order", () => {
    const orchard = { id: "orchard", name: "Orchard", workspaceRoot: "/d/orchard" };
    const withOrchard = (overrides: Partial<ChatTreeConfig> = {}): ChatTreeConfig =>
      config({ projects: [shared, kitchen, garden, orchard], ...overrides });

    it("places a dragged project after the one it is dropped on, within its group", () => {
      const onReorderProjects = vi.fn(async () => {});
      render(<SessionList {...props({ chatTree: withOrchard({ onReorderProjects }) })} />);
      dragOnto(
        screen.getByRole("button", { name: /^Garden,/ }),
        screen.getByRole("button", { name: /^Orchard,/ }),
        () => expect(document.querySelector("[data-insertion='after']")).not.toBeNull()
      );
      expect(onReorderProjects).toHaveBeenCalledWith(["kitchen", "orchard", "garden"]);
      expect(document.querySelector("[data-insertion]")).toBeNull();
    });

    it("keeps a press that does not travel a click, and a drag's release never one", () => {
      const onReorderProjects = vi.fn(async () => {});
      const onOpenProject = vi.fn();
      render(
        <SessionList {...props({ chatTree: withOrchard({ onReorderProjects, onOpenProject }) })} />
      );
      const garden = screen.getByRole("button", { name: /^Garden,/ });
      fireEvent.pointerDown(garden, { button: 0, isPrimary: true, clientX: 10, clientY: 10 });
      fireEvent.pointerMove(garden, { clientX: 12, clientY: 11 });
      fireEvent.pointerUp(garden, { clientX: 12, clientY: 11 });
      fireEvent.click(garden);
      expect(onOpenProject).toHaveBeenCalledTimes(1);
      expect(onReorderProjects).not.toHaveBeenCalled();

      dragOnto(garden, garden);
      expect(onOpenProject).toHaveBeenCalledTimes(1);
      expect(onReorderProjects).not.toHaveBeenCalled();
    });

    it("lets go of a held project on Escape", () => {
      const onReorderProjects = vi.fn(async () => {});
      render(<SessionList {...props({ chatTree: withOrchard({ onReorderProjects }) })} />);
      const orchard = screen.getByRole("button", { name: /^Orchard,/ });
      fireEvent.pointerDown(screen.getByRole("button", { name: /^Garden,/ }), {
        button: 0,
        isPrimary: true,
        clientX: 10,
        clientY: 10
      });
      fireEvent.pointerMove(orchard, { clientX: 10, clientY: 60 });
      fireEvent.keyDown(window, { key: "Escape" });
      expect(document.querySelector("[data-insertion]")).toBeNull();
      fireEvent.pointerUp(orchard, { clientX: 10, clientY: 60 });
      expect(onReorderProjects).not.toHaveBeenCalled();
    });

    it("takes no project dropped across the pinned boundary", () => {
      const onReorderProjects = vi.fn(async () => {});
      render(<SessionList {...props({ chatTree: withOrchard({ onReorderProjects }) })} />);
      dragOnto(
        screen.getByRole("button", { name: /^Garden,/ }),
        screen.getByRole("button", { name: /^Kitchen,/ }),
        () => expect(document.querySelector("[data-insertion]")).toBeNull()
      );
      expect(onReorderProjects).not.toHaveBeenCalled();
    });

    it("moves a project up or down from its menu, and offers neither past the group's end", async () => {
      const onReorderProjects = vi.fn(async () => {});
      render(<SessionList {...props({ chatTree: withOrchard({ onReorderProjects }) })} />);
      fireEvent.contextMenu(screen.getByRole("button", { name: /^Orchard,/ }));
      expect(screen.queryByRole("menuitem", { name: "Move down" })).toBeNull();
      fireEvent.click(await screen.findByRole("menuitem", { name: "Move up" }));
      expect(onReorderProjects).toHaveBeenCalledWith(["kitchen", "orchard", "garden"]);
    });
  });
});
