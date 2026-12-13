import { describe, expect, it, vi } from "vitest";
import { INITIAL_APP_SHELL, type AppShellState } from "../application/app-shell-store.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import { followProvenance, provenanceWorld, type ProvenanceNavigation } from "./use-provenance.js";

/** Applies the updaters `followProvenance` handed to `setShell`, in order. */
function navigation(): { nav: ProvenanceNavigation; shell: () => AppShellState } {
  let state: AppShellState = INITIAL_APP_SHELL;
  const nav: ProvenanceNavigation = {
    setShell: (update) => {
      state = typeof update === "function" ? update(state) : update;
    },
    focusChat: vi.fn(),
    toChatTab: vi.fn(),
    pinInCode: vi.fn(),
    openFolder: vi.fn()
  };
  return { nav, shell: () => state };
}

describe("followProvenance", () => {
  it("opens a chat's page: the Canvas pin waits on that chat, then the chat is focused", () => {
    const { nav, shell } = navigation();
    followProvenance(
      { kind: "chat", projectId: "p1", sessionId: "s1", path: "artifacts/pitch/index.html" },
      nav
    );
    expect(shell().canvasSessionId).toBe("s1");
    expect(shell().canvasPath).toBe("artifacts/pitch/index.html");
    expect(shell().canvasOpen).toBe(true);
    expect(nav.focusChat).toHaveBeenCalledWith("s1", "p1");
  });

  it("opens a chat without a pin when the source names no page", () => {
    const { nav, shell } = navigation();
    followProvenance({ kind: "chat", projectId: "p1", sessionId: "s1" }, nav);
    expect(shell().canvasOpen).toBe(false);
    expect(nav.focusChat).toHaveBeenCalledWith("s1", "p1");
  });

  it("opens a design in the Design tab", () => {
    const { nav, shell } = navigation();
    followProvenance({ kind: "design", projectId: "d1" }, nav);
    expect(shell().designTab).toBe(true);
    expect(shell().designProjectId).toBe("d1");
  });

  it("opens an app's page in the Code tab and asks for the pin once that tab serves it", () => {
    const { nav, shell } = navigation();
    followProvenance({ kind: "workspace", root: "/work/shop", file: "site/index.html" }, nav);
    expect(shell().surface).toBe("code");
    expect(shell().designTab).toBe(false);
    expect(nav.pinInCode).toHaveBeenCalledWith({ root: "/work/shop", file: "site/index.html" });
  });

  it("relaunches the window on another folder the app can reopen, without a pin", () => {
    const { nav, shell } = navigation();
    followProvenance({ kind: "workspace", root: "/work/shop", recentId: "recent-7" }, nav);
    expect(nav.openFolder).toHaveBeenCalledWith("recent-7");
    expect(nav.pinInCode).not.toHaveBeenCalled();
    expect(shell().surface).toBe(INITIAL_APP_SHELL.surface);
  });

  it("opens the Library page from the Chat tab", () => {
    const { nav, shell } = navigation();
    followProvenance({ kind: "library" }, nav);
    expect(nav.toChatTab).toHaveBeenCalled();
    expect(shell().chatDestination).toEqual({ page: "library" });
  });
});

describe("provenanceWorld", () => {
  const projects: ChatProjectSummary[] = [
    { id: "c1", name: "Chats", workspaceRoot: "/projects/chats" },
    { id: "d1", name: "Landing", workspaceRoot: "/designs/landing", design: {} as never }
  ];

  it("tells chat projects from designs and names the project the runtime serves", () => {
    const world = provenanceWorld(projects, {
      servedRoot: "/projects/chats/chat-2",
      workspaceRoot: "/work/shop"
    });
    expect([...world.chatProjectIds]).toEqual(["c1"]);
    expect([...world.designProjectIds]).toEqual(["d1"]);
    expect(world.activeChatProjectId).toBe("c1");
    expect(world.codeWorkspace).toBe("/work/shop");
    expect(world.recentFolders).toBeNull();
  });

  it("finds the folders the native shell can still open by their normalized path", () => {
    const world = provenanceWorld(projects, {
      servedRoot: null,
      workspaceRoot: "/work/shop",
      recents: [{ id: "r1", name: "api", path: "/work/api/", lastOpened: 1 }]
    });
    expect(world.recentFolders?.get("/work/api")).toBe("r1");
  });
});
