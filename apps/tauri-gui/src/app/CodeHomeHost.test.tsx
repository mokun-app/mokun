// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import { INITIAL_CHAT_STORE_VIEW } from "../application/chat-store-view.js";
import type { ProjectHomeTab } from "../application/project-home.js";
import type { AppCommands } from "./use-app-commands.js";
import type { ChatDestinationCommands } from "./use-chat-destination.js";
import type { CodeHomeSupport } from "./use-code-tree-config.js";
import { CodeHomeHost, type CodeHomeHostInput } from "./CodeHomeHost.js";

afterEach(cleanup);

const ROOT = "/work/garden-app";
const chatStore = {
  executeRaw: async () => ({ kind: "ok", result: {} }),
  execute: async () => true,
  command: async () => ({ kind: "done" }),
  subscribe: () => () => undefined,
  getSnapshot: () => INITIAL_CHAT_STORE_VIEW
} as unknown as ChatStore;

function support(overrides: Partial<CodeHomeSupport> = {}): CodeHomeSupport {
  return {
    chatsOf: () => [
      { id: "c1", title: "Water plan", updatedAt: Date.now(), preview: "- Water **daily**" }
    ],
    runtimes: { pooled: new Set(), busy: new Set(), activity: {} },
    activity: {},
    folderOf: () => ({ root: ROOT, name: "garden-app", recentId: "r1" }),
    folderRoots: () => [ROOT],
    terminalRoots: () => [],
    instructionFile: () => "AGENTS.md",
    openChat: () => false,
    onReveal: vi.fn(),
    onCopyPath: vi.fn(),
    onSleep: vi.fn(),
    onRemove: vi.fn(),
    onStart: vi.fn(),
    onStartChat: vi.fn(async () => undefined),
    onNewChatIn: vi.fn(),
    ...overrides
  };
}

function input(tab: ProjectHomeTab, overrides: Partial<CodeHomeHostInput> = {}): CodeHomeHostInput {
  return {
    theme: "light",
    root: ROOT,
    tab,
    sectionMemory: {},
    chatStore,
    view: {
      connection: "ready",
      approvalMode: "accept-edits",
      stream: { workspaceRoot: "/work/garden-app" }
    } as ShellChatView,
    commands: {} as AppCommands,
    uncommitted: {
      files: [],
      stashes: 0,
      error: null,
      notRepo: false,
      loading: false,
      follow: () => () => {},
      reload: () => {},
      discardFile: () => {},
      discardHunk: () => {}
    },
    support: support(),
    workspaceRoot: "/work/other",
    customize: { panes: [], content: {}, indexList: null },
    ownSections: new Set(),
    startComposer: {},
    destinations: {
      selectHomeTab: vi.fn(),
      selectHomeSection: vi.fn(),
      leave: vi.fn()
    } as unknown as ChatDestinationCommands,
    platform: "macos",
    revealLabel: "Reveal in Finder",
    homeDir: "/work",
    openEditorFile: vi.fn(),
    ...overrides
  };
}

describe("a code workspace's home", () => {
  it("shows the chat home's frame with the code tabs and the folder path", () => {
    render(<CodeHomeHost {...input("chats")} />);
    expect(screen.getByRole("heading", { name: "garden-app" })).toBeDefined();
    expect(screen.getByText("~/garden-app")).toBeDefined();
    for (const name of [/^Chats/, /^Changes/, /^Knowledge/, /^Settings/]) {
      expect(screen.getByRole("radio", { name })).toBeDefined();
    }
    expect(screen.queryByRole("radio", { name: /^Files/ })).toBeNull();
    expect(screen.getByPlaceholderText("Start a chat in garden-app")).toBeDefined();
    expect(screen.getByText("Water daily")).toBeDefined();
  });

  it("starts a new chat in the folder from the header", () => {
    const own = support();
    render(<CodeHomeHost {...input("chats", { support: own })} />);
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(own.onNewChatIn).toHaveBeenCalledWith(expect.objectContaining({ root: ROOT }));
  });

  it("shows the approval mode in the composer only while the workspace's runtime is attached", () => {
    const { unmount } = render(<CodeHomeHost {...input("chats")} />);
    expect(screen.queryByRole("button", { name: "Approval mode" })).toBeNull();
    unmount();
    render(<CodeHomeHost {...input("chats", { workspaceRoot: ROOT })} />);
    expect(screen.getByRole("button", { name: "Approval mode" })).toBeTruthy();
  });

  it("offers Pin to top first in the project actions menu", () => {
    render(<CodeHomeHost {...input("chats")} />);
    fireEvent.click(screen.getByRole("button", { name: "Project actions" }));
    expect(screen.getAllByRole("menuitem")[0]?.textContent).toContain("Pin to top");
  });

  it("shows the instruction file's text, not its name, and its preview in Knowledge", async () => {
    const store = {
      ...chatStore,
      executeRaw: async (name: string) =>
        name === "readWorkspaceFile"
          ? {
              kind: "ok",
              result: { success: true, content: "Be brief.\nNo emoji.", modifiedAtMs: 1 }
            }
          : { kind: "ok", result: {} }
    } as unknown as ChatStore;
    const attached = { workspaceRoot: ROOT, chatStore: store };
    const { unmount } = render(<CodeHomeHost {...input("chats", attached)} />);
    await vi.waitFor(() => expect(screen.getByText(/Be brief\./)).toBeDefined());
    unmount();
    render(
      <CodeHomeHost
        {...input("knowledge", {
          ...attached,
          sectionMemory: { [`${ROOT}\u0000knowledge`]: "instructions" }
        })}
      />
    );
    await vi.waitFor(() => expect(screen.getByText(/No emoji\./)).toBeDefined());
    expect(screen.getByRole("button", { name: "Open in editor" })).toBeDefined();
  });

  it("adds an instruction file for a folder without one and opens it", async () => {
    const operations: string[] = [];
    const store = {
      ...chatStore,
      executeRaw: async (name: string, params: { op?: string }) => {
        if (name === "workspaceFileOperation") operations.push(String(params.op));
        return { kind: "ok", result: { success: true, path: "AGENTS.md", runId: null } };
      }
    } as unknown as ChatStore;
    const own = support({ instructionFile: () => undefined });
    const view = input("knowledge", {
      support: own,
      workspaceRoot: ROOT,
      chatStore: store,
      sectionMemory: { [`${ROOT}\u0000knowledge`]: "instructions" }
    });
    render(<CodeHomeHost {...view} />);
    fireEvent.click(screen.getByRole("button", { name: "Add instructions" }));
    await vi.waitFor(() => expect(view.openEditorFile).toHaveBeenCalledWith("AGENTS.md"));
    expect(operations).toEqual(["createFile"]);
  });

  it("says Asleep once, as the chip, for a folder without a runtime", () => {
    render(<CodeHomeHost {...input("chats")} />);
    expect(screen.getAllByText("Asleep")).toHaveLength(1);
  });

  it("works General asleep and offers Start where the runtime must answer", () => {
    const own = support();
    const view = input("settings", { support: own });
    const { rerender } = render(<CodeHomeHost {...view} />);
    // General is the folder itself.
    expect(screen.getByText("Project folder")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
    rerender(<CodeHomeHost {...view} sectionMemory={{ [`${ROOT}\u0000settings`]: "mcp" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(own.onStart).toHaveBeenCalled();
  });

  it("starts a chat through the folder's routing", async () => {
    const own = support();
    render(<CodeHomeHost {...input("chats", { support: own })} />);
    const field = screen.getByPlaceholderText("Start a chat in garden-app");
    fireEvent.change(field, { target: { value: "Water the beds" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await vi.waitFor(() => expect(own.onStartChat).toHaveBeenCalled());
    expect(own.onStartChat).toHaveBeenCalledWith(
      expect.objectContaining({ root: ROOT }),
      expect.objectContaining({ text: "Water the beds" })
    );
  });

  it("opens a tab through the destination commands", () => {
    const view = input("chats");
    render(<CodeHomeHost {...view} />);
    fireEvent.click(screen.getByRole("radio", { name: /^Knowledge/ }));
    expect(view.destinations.selectHomeTab).toHaveBeenCalledWith("knowledge");
  });

  it("shows the Start notice on a Knowledge section that needs the runtime", () => {
    const own = support();
    render(
      <CodeHomeHost
        {...input("knowledge", {
          support: own,
          sectionMemory: { [`${ROOT}\u0000knowledge`]: "memories" }
        })}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(own.onStart).toHaveBeenCalled();
  });
});
