// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { SessionSummary } from "../../application/session-store.js";
import type { CodeTreeConfig } from "./CodeProjectTree.js";
import { NO_WORKSPACE_RUNTIMES, type CodeFolder } from "./code-project-tree.js";
import { SessionList, type SessionListProps } from "./SessionList.js";

const ORBIT: CodeFolder = {
  root: "/home/ada/orbit",
  name: "orbit",
  recentId: "r1",
  lastOpened: 300
};
const LEDGER: CodeFolder = {
  root: "/home/ada/ledger",
  name: "ledger",
  recentId: "r2",
  lastOpened: 200
};

const chat = (id: string, root: string, extra: Partial<SessionSummary> = {}): SessionSummary => ({
  id,
  title: id,
  updatedAt: 1,
  workspaceRoot: root,
  ...extra
});

function config(overrides: Partial<CodeTreeConfig> = {}): CodeTreeConfig {
  return {
    folders: [ORBIT, LEDGER],
    active: ORBIT,
    activeSessions: [chat("orbit-1", ORBIT.root)],
    sessions: [chat("ledger-1", LEDGER.root), chat("ledger-old", LEDGER.root, { archivedAt: 5 })],
    runtimes: NO_WORKSPACE_RUNTIMES,
    liveActivity: {},
    platform: "linux",
    onOpenProject: vi.fn(),
    onNewChatIn: vi.fn(),
    onOpenSettings: vi.fn(),
    onReveal: vi.fn(),
    onCopyPath: vi.fn(),
    onSleep: vi.fn(),
    onRemove: vi.fn(),
    ...overrides
  };
}

function props(overrides: Partial<SessionListProps> = {}): SessionListProps {
  return {
    mode: "light",
    sessions: [],
    selectedSessionId: "orbit-1",
    onSelectSession: () => {},
    onRenameSession: () => {},
    onDeleteSession: () => {},
    codeTree: config(),
    ...overrides
  };
}

const folderRows = (): string[] =>
  screen
    .getAllByRole("button", { name: /^(orbit|ledger),/ })
    .map((row) => row.getAttribute("data-project-id") ?? "");

function openMenu(name: RegExp): HTMLElement {
  fireEvent.contextMenu(screen.getByRole("button", { name }));
  return screen.getByRole("menu");
}

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe("Code project tree", () => {
  it("offers Project settings on every folder's menu, by its root", () => {
    const codeTree = config();
    render(<SessionList {...props({ codeTree })} />);
    fireEvent.click(
      within(openMenu(/^ledger,/)).getByRole("menuitem", { name: /Project settings/ })
    );
    expect(codeTree.onOpenSettings).toHaveBeenCalledWith(LEDGER.root);
  });

  it("pins a folder to the top and keeps that order across a remount", () => {
    const { unmount } = render(<SessionList {...props()} />);
    expect(folderRows()).toEqual(["/home/ada/orbit", "/home/ada/ledger"]);
    fireEvent.click(within(openMenu(/^ledger,/)).getByRole("menuitem", { name: "Pin to top" }));
    expect(folderRows()).toEqual(["/home/ada/ledger", "/home/ada/orbit"]);
    expect(screen.getByRole("img", { name: "Pinned" })).toBeDefined();
    unmount();
    render(<SessionList {...props()} />);
    expect(folderRows()).toEqual(["/home/ada/ledger", "/home/ada/orbit"]);
    fireEvent.click(within(openMenu(/^ledger,/)).getByRole("menuitem", { name: "Unpin" }));
    expect(folderRows()).toEqual(["/home/ada/orbit", "/home/ada/ledger"]);
  });

  it("moves a folder down and up inside its group", () => {
    render(<SessionList {...props()} />);
    fireEvent.click(within(openMenu(/^orbit,/)).getByRole("menuitem", { name: "Move down" }));
    expect(folderRows()).toEqual(["/home/ada/ledger", "/home/ada/orbit"]);
    expect(within(openMenu(/^ledger,/)).queryByRole("menuitem", { name: "Move up" })).toBeNull();
  });

  it("counts the archived chats of every listed folder on the Archive row", () => {
    render(<SessionList {...props({ onOpenArchive: vi.fn() })} />);
    expect(screen.getByRole("button", { name: "Archive" }).textContent).toContain("1");
  });

  it("shows no chat of the open folder that was created but not sent", () => {
    const codeTree = config({
      activeSessions: [chat("orbit-1", ORBIT.root), chat("fresh", ORBIT.root, { unsent: true })]
    });
    render(<SessionList {...props({ codeTree })} />);
    expect(screen.getByRole("button", { name: /^orbit-1,/ })).toBeDefined();
    expect(screen.queryByRole("button", { name: /^fresh,/ })).toBeNull();
  });

  it("shows a skeleton, not 'No chats yet', while the open folder's runtime has not answered", () => {
    const codeTree = config({ activeSessions: null, sessions: [chat("ledger-1", LEDGER.root)] });
    render(<SessionList {...props({ codeTree, listState: "loading" })} />);
    expect(screen.getByRole("status", { name: "Loading chats…" })).toBeDefined();
    expect(screen.queryByText("No chats yet")).toBeNull();
  });

  it("replaces the whole list with the loading state, then the error with its retry", () => {
    const codeTree = config({ activeSessions: null, sessions: [] });
    const onRetryLoad = vi.fn();
    const { rerender } = render(<SessionList {...props({ codeTree, listState: "loading" })} />);
    expect(screen.getByRole("status", { name: "Loading chats…" })).toBeDefined();
    expect(screen.queryByText("No chats yet")).toBeNull();
    rerender(<SessionList {...props({ codeTree, listState: "error", onRetryLoad })} />);
    expect(screen.getByRole("status").textContent).toContain("Couldn't load chats");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetryLoad).toHaveBeenCalledTimes(1);
  });
});

describe("Chat list states", () => {
  it("shows no sentence for an empty list, whether loading or answered", () => {
    const { rerender } = render(
      <SessionList {...props({ codeTree: undefined, listState: "loading" })} />
    );
    expect(screen.queryByText("No chats yet")).toBeNull();
    rerender(<SessionList {...props({ codeTree: undefined, listState: "ready" })} />);
    expect(screen.queryByText("No chats yet")).toBeNull();
  });
});
