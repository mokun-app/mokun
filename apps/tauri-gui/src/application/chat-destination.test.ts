import { describe, expect, it } from "vitest";
import { INITIAL_APP_SHELL, shellSurfaceSelected, type AppShellState } from "./app-shell-store.js";
import {
  shellAgentsRequested,
  shellChatDestination,
  shellChatDestinationLeft,
  shellChatDestinationOpened,
  shellCodeHomeOpened,
  shellProjectHomeOpened,
  shellProjectHomeSectionSelected,
  shellProjectHomeTabSelected
} from "./chat-destination.js";
import { sectionOf } from "./project-home.js";
import { shellClientSurfaceSelected } from "./design-shell.js";

const chat: AppShellState = { ...INITIAL_APP_SHELL, surface: "chat" };

describe("chat destinations", () => {
  it("opens Library, same reference on a repeat", () => {
    const library = shellChatDestinationOpened(chat, "library");
    expect(library.chatDestination).toEqual({ page: "library" });
    expect(shellChatDestinationOpened(library, "library")).toBe(library);
  });

  it("opens a project's home on its tab and keeps the section each tab was left on", () => {
    const home = shellProjectHomeOpened(chat, "p1");
    expect(home.chatDestination).toEqual({ page: "projectHome", projectId: "p1", tab: "chats" });
    expect(shellProjectHomeOpened(home, "p1")).toBe(home);
    const mcp = shellProjectHomeOpened(home, "p1", { section: "mcp" });
    expect(mcp.chatDestination).toEqual({ page: "projectHome", projectId: "p1", tab: "settings" });
    const sources = shellProjectHomeSectionSelected(mcp, "sources");
    expect(sources.chatDestination).toEqual({
      page: "projectHome",
      projectId: "p1",
      tab: "knowledge"
    });
    // Coming back to Settings finds MCP, per project.
    const back = shellProjectHomeTabSelected(sources, "settings");
    expect(sectionOf(back.projectHomeSections, "p1", "settings")).toBe("mcp");
    expect(sectionOf(back.projectHomeSections, "p2", "settings")).toBe("general");
    expect(sectionOf(back.projectHomeSections, "p1", "knowledge")).toBe("sources");
  });

  it("opening a home changes no chat and keeps the shell's dialogs", () => {
    const withModal: AppShellState = { ...chat, modal: { kind: "settings" } };
    const home = shellProjectHomeOpened(withModal, "p1", { tab: "files" });
    expect(home.modal).toEqual({ kind: "settings" });
    expect(home.chatDestination).toMatchObject({ page: "projectHome", tab: "files" });
    expect(shellChatDestination(home)).toBe(home.chatDestination);
    expect(shellChatDestination({ ...home, surface: "code" })).toBeNull();
  });

  it("returns to the chat and leaves dialogs alone", () => {
    const settings: AppShellState = {
      ...shellChatDestinationOpened(chat, "library"),
      modal: { kind: "settings" }
    };
    expect(shellChatDestinationOpened(settings, "agents").modal).toEqual({ kind: "settings" });
    const left = shellChatDestinationLeft(settings);
    expect(left.chatDestination).toBeNull();
    expect(left.modal).toEqual({ kind: "settings" });
    expect(shellChatDestinationLeft(left)).toBe(left);
  });

  it("shows only on the Chat tab and clears on a Code or Design switch", () => {
    const library = shellChatDestinationOpened(chat, "library");
    expect(shellChatDestination(library)).toEqual({ page: "library" });
    expect(shellChatDestination({ ...library, designTab: true })).toBeNull();
    expect(shellChatDestination({ ...library, surface: "code" })).toBeNull();
    expect(shellSurfaceSelected(library, "code").chatDestination).toBeNull();
    expect(shellClientSurfaceSelected(library, "design").chatDestination).toBeNull();
    expect(shellClientSurfaceSelected(library, "code").chatDestination).toBeNull();
  });

  it("opens Agents in the Chat and the Code tab, and nowhere else", () => {
    const agents = shellChatDestinationOpened(chat, "agents");
    expect(agents.chatDestination).toEqual({ page: "agents" });
    expect(shellChatDestinationOpened(agents, "agents")).toBe(agents);
    expect(shellChatDestination(agents)).toEqual({ page: "agents" });
    expect(shellChatDestination({ ...agents, surface: "code" })).toEqual({ page: "agents" });
    expect(shellChatDestination({ ...agents, designTab: true })).toBeNull();
    // Library stays Chat-only.
    const library = shellChatDestinationOpened(chat, "library");
    expect(shellChatDestination({ ...library, surface: "code" })).toBeNull();
    // A tab switch still returns to the chat.
    expect(shellSurfaceSelected(agents, "code").chatDestination).toBeNull();
  });
});

describe("skills and connectors pages", () => {
  it.each(["skills", "connectors"] as const)(
    "open %s in the Chat and the Code tab, and nowhere else",
    (page) => {
      const opened = shellChatDestinationOpened(chat, page);
      expect(opened.chatDestination).toEqual({ page });
      expect(shellChatDestinationOpened(opened, page)).toBe(opened);
      expect(shellChatDestination(opened)).toEqual({ page });
      expect(shellChatDestination({ ...opened, surface: "code" })).toEqual({ page });
      expect(shellChatDestination({ ...opened, designTab: true })).toBeNull();
      expect(shellSurfaceSelected(opened, "code").chatDestination).toBeNull();
    }
  );
});

describe("archive page", () => {
  it("opens in the Chat and the Code tab, and nowhere else", () => {
    const archive = shellChatDestinationOpened(chat, "archive");
    expect(archive.chatDestination).toEqual({ page: "archive" });
    expect(shellChatDestinationOpened(archive, "archive")).toBe(archive);
    expect(shellChatDestination(archive)).toEqual({ page: "archive" });
    expect(shellChatDestination({ ...archive, surface: "code" })).toEqual({ page: "archive" });
    expect(shellChatDestination({ ...archive, designTab: true })).toBeNull();
    expect(shellSurfaceSelected(archive, "code").chatDestination).toBeNull();
  });
});

describe("agents requests", () => {
  const prefill = { prompt: "File my receipts.", title: "Receipts", grants: ["mail_search"] };

  it("opens the Agents page on a new agent filled from a chat", () => {
    const opened = shellAgentsRequested(chat, { kind: "new", prefill });
    expect(opened.chatDestination).toEqual({
      page: "agents",
      request: { key: 1, kind: "new", prefill }
    });
    expect(shellChatDestination(opened)).toBe(opened.chatDestination);
  });

  it("numbers each request so the page opens it once", () => {
    const first = shellAgentsRequested(chat, { kind: "edit", name: "morning" });
    const second = shellAgentsRequested(first, { kind: "edit", name: "morning" });
    expect(second.chatDestination).toEqual({
      page: "agents",
      request: { key: 2, kind: "edit", name: "morning" }
    });
  });

  it("drops the request when the page is opened from the sidebar again after leaving", () => {
    const requested = shellAgentsRequested(chat, { kind: "edit", name: "morning" });
    const reopened = shellChatDestinationOpened(shellChatDestinationLeft(requested), "agents");
    expect(reopened.chatDestination).toEqual({ page: "agents" });
  });
});

describe("a code workspace's home", () => {
  const code: AppShellState = { ...INITIAL_APP_SHELL, surface: "code" };

  it("shows in the Code tab only, on its tab, same reference on a repeat", () => {
    const home = shellCodeHomeOpened(code, "/work/garden");
    expect(home.chatDestination).toEqual({ page: "codeHome", root: "/work/garden", tab: "chats" });
    expect(shellChatDestination(home)).toBe(home.chatDestination);
    expect(shellCodeHomeOpened(home, "/work/garden")).toBe(home);
    expect(shellChatDestination({ ...home, surface: "chat" })).toBeNull();
  });

  it("keeps the section a folder's tab was left on, apart from every chat project's", () => {
    const home = shellCodeHomeOpened(code, "/work/garden", { section: "mcp" });
    expect(home.chatDestination).toMatchObject({ page: "codeHome", tab: "settings" });
    const memories = shellProjectHomeSectionSelected(home, "skills");
    expect(memories.chatDestination).toMatchObject({ page: "codeHome", tab: "settings" });
    expect(sectionOf(memories.projectHomeSections, "/work/garden", "settings")).toBe("skills");
    expect(sectionOf(memories.projectHomeSections, "p1", "settings")).toBe("general");
  });

  it("selects the Changes tab like any other", () => {
    const home = shellCodeHomeOpened(code, "/work/garden");
    expect(shellProjectHomeTabSelected(home, "changes").chatDestination).toMatchObject({
      page: "codeHome",
      tab: "changes"
    });
  });
});
