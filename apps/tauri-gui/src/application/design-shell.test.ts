import { describe, expect, it } from "vitest";

import { resolveShellLayout, SHELL_METRICS } from "./derived/shell-layout.js";
import {
  INITIAL_APP_SHELL,
  shellBrowserExpandedSet,
  shellBrowserSet,
  shellCanvasClosed,
  shellCanvasOpened,
  shellCompanion,
  shellLayoutInput,
  initialAppShell,
  persistDesignProject,
  persistSurface,
  readPersistedDesignTab,
  readPersistedSurface
} from "./app-shell-store.js";
import {
  clientSurfaceOf,
  companionWidthColumn,
  chatConnectRoot,
  chatProjectToServe,
  runtimeSurfaceOf,
  servesRoot,
  shellChatProjectOpened,
  shellChatProjectSelected,
  shellClientSurfaceSelected,
  shellDesignProjectOpened,
  shellOpenedInDesign
} from "./design-shell.js";
import { shellInspectorModeSet, shellSidebarModeSet } from "./app-shell-store.js";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key)
  };
}

describe("Design tab shell", () => {
  it("runs on the chat runtime — never a third runtime surface", () => {
    expect(runtimeSurfaceOf("design")).toBe("chat");
    expect(runtimeSurfaceOf("code")).toBe("code");
    const design = shellClientSurfaceSelected(INITIAL_APP_SHELL, "design");
    expect(design).toMatchObject({ surface: "chat", designTab: true });
    expect(clientSurfaceOf(design)).toBe("design");
    expect(clientSurfaceOf(shellClientSurfaceSelected(design, "chat"))).toBe("chat");
    expect(shellClientSurfaceSelected(design, "design")).toBe(design);
  });

  it("keeps the Settings dialog open across every tab switch", () => {
    const chat = { ...INITIAL_APP_SHELL, surface: "chat" as const, modal: { kind: "settings" } };
    expect(shellClientSurfaceSelected(chat as never, "design").modal).toEqual({ kind: "settings" });
    expect(shellClientSurfaceSelected(chat as never, "code").modal).toEqual({ kind: "settings" });
  });

  it("opens a project with its preview and connects the chat runtime to its folder", () => {
    const design = shellClientSurfaceSelected(INITIAL_APP_SHELL, "design");
    const projects = [{ id: "p1", workspaceRoot: "/projects/p1" }];
    expect(chatConnectRoot(design, projects)).toBeNull();
    const open = shellDesignProjectOpened(design, "p1");
    expect(open).toMatchObject({ designProjectId: "p1", browserOpen: false });
    expect(shellCompanion(open)).toBe("browser");
    expect(chatConnectRoot(open, projects)).toBe("/projects/p1");
    expect(chatConnectRoot(shellClientSurfaceSelected(open, "chat"), projects)).toBeNull();
    const closed = shellDesignProjectOpened(open, null);
    expect(closed.designProjectId).toBeNull();
    expect(shellCompanion(closed)).toBe("none");
  });

  it("names the project the one chat runtime serves — a switch is a call, not a reconnect", () => {
    const projects = [
      { id: "c1", workspaceRoot: "/chat/c1" },
      { id: "d1", workspaceRoot: "/design/d1", design: { outputType: "website" } }
    ];
    const design = shellDesignProjectOpened(
      shellClientSurfaceSelected(INITIAL_APP_SHELL, "design"),
      "d1"
    );
    expect(chatProjectToServe(design, projects)).toEqual({ id: "d1", root: "/design/d1" });
    const chat = shellChatProjectSelected(
      shellClientSurfaceSelected(design, "chat"),
      "/chat/c1",
      projects
    );
    expect(chatProjectToServe(chat, projects)).toEqual({ id: "c1", root: "/chat/c1" });
    // No project picked yet: the runtime keeps what it serves.
    expect(
      chatProjectToServe(shellClientSurfaceSelected(INITIAL_APP_SHELL, "design"), projects)
    ).toBeNull();
    // A folder that is no listed project is never served by id.
    expect(chatProjectToServe({ ...chat, chatProjectRoot: "/elsewhere" }, projects)).toBeNull();
  });

  it("gives each tab its own project: Design → Chat returns to the chat project, preview closed", () => {
    const projects = [
      { id: "c1", workspaceRoot: "/chat/c1" },
      { id: "shared", workspaceRoot: "/chat/shared", isSharedChatSpace: true },
      { id: "d1", workspaceRoot: "/design/d1", design: { outputType: "deck" } }
    ];
    const chat = { ...INITIAL_APP_SHELL, surface: "chat" as const };
    // Leaving Chat remembers the project the runtime served (a chat folder inside it counts).
    const facts = { liveRoot: "/chat/c1/chats/s1", appRoot: "/chat/c1", projects };
    const design = shellDesignProjectOpened(
      shellClientSurfaceSelected(chat, "design", facts),
      "d1"
    );
    expect(design).toMatchObject({ chatProjectRoot: "/chat/c1" });
    expect(shellCompanion(design)).toBe("browser");
    expect(chatConnectRoot(design, projects)).toBe("/design/d1");
    // Back in Chat: the chat project, no preview; the design stays open for the Design tab.
    const back = shellClientSurfaceSelected(design, "chat", { ...facts, liveRoot: "/design/d1" });
    expect(back).toMatchObject({ designProjectId: "d1" });
    expect(shellCompanion(back)).toBe("none");
    expect(chatConnectRoot(back, projects)).toBe("/chat/c1");
    // …and Chat → Design brings the open design back with its preview.
    const returned = shellClientSurfaceSelected(back, "design", facts);
    expect(returned.designProjectId).toBe("d1");
    expect(shellCompanion(returned)).toBe("browser");
    // A design folder never becomes the Chat tab's project.
    expect(shellChatProjectSelected(back, "/design/d1", projects)).toBe(back);
    expect(shellChatProjectSelected(back, "/chat/shared", projects).chatProjectRoot).toBe(
      "/chat/shared"
    );
  });

  it("falls back to the window's chat project, then the shared space, when launched into Design", () => {
    const projects = [
      { id: "shared", workspaceRoot: "/chat/shared", isSharedChatSpace: true },
      { id: "d1", workspaceRoot: "/design/d1", design: { outputType: "deck" } }
    ];
    const design = shellDesignProjectOpened(
      shellClientSurfaceSelected({ ...INITIAL_APP_SHELL, surface: "chat" }, "design"),
      "d1"
    );
    const facts = { liveRoot: "/design/d1", appRoot: "/design/d1", projects };
    expect(shellClientSurfaceSelected(design, "chat", facts).chatProjectRoot).toBe("/chat/shared");
    const own = { ...facts, projects: [...projects, { id: "c", workspaceRoot: "/chat/c" }] };
    expect(
      shellClientSurfaceSelected(design, "chat", { ...own, appRoot: "/chat/c" }).chatProjectRoot
    ).toBe("/chat/c");
  });

  it("Code shows its inspector only beside an open chat, never on Agents or Archive", () => {
    const code = { ...INITIAL_APP_SHELL, surface: "code" as const };
    expect(shellLayoutInput(code, 1600, true, false).supportsInspector).toBe(false);
    expect(shellLayoutInput(code, 1600, true, true).supportsInspector).toBe(true);
    const agents = { ...code, chatDestination: { page: "agents" as const } };
    expect(shellLayoutInput(agents, 1600, true, true).supportsInspector).toBe(false);
  });

  it("starts Design with the sidebar open and the inspector hidden and keeps its toggles apart", () => {
    const chat = { ...INITIAL_APP_SHELL, surface: "chat" as const };
    const design = shellClientSurfaceSelected(chat, "design");
    expect(shellLayoutInput(design, 1600)).toMatchObject({
      sidebarMode: "auto",
      inspectorMode: "hidden"
    });
    const shown = shellInspectorModeSet(design, "shown");
    expect(shellLayoutInput(shown, 1600)).toMatchObject({
      sidebarMode: "auto",
      inspectorMode: "shown"
    });
    // Chat keeps its own policy.
    expect(shellLayoutInput(shellClientSurfaceSelected(shown, "chat"), 1600)).toMatchObject({
      sidebarMode: "auto",
      inspectorMode: "auto"
    });
    const hiddenInChat = shellSidebarModeSet(chat, "hidden");
    expect(
      shellLayoutInput(shellClientSurfaceSelected(hiddenInChat, "design"), 1600).sidebarMode
    ).toBe("auto");
    const hiddenInDesign = shellSidebarModeSet(design, "hidden");
    expect(shellLayoutInput(hiddenInDesign, 1600).sidebarMode).toBe("hidden");
    expect(
      shellLayoutInput(shellClientSurfaceSelected(hiddenInDesign, "chat"), 1600).sidebarMode
    ).toBe("auto");
    expect(shellClientSurfaceSelected(shown, "chat").designPanels.inspectorMode).toBe("shown");
  });

  it("persists the tab as a chat surface older builds still read", () => {
    const storage = memoryStorage();
    persistSurface("design", storage);
    expect(readPersistedSurface(storage)).toBe("chat");
    expect(readPersistedDesignTab(storage)).toBe(true);
    persistSurface("chat", storage);
    expect(readPersistedDesignTab(storage)).toBe(false);
  });

  it("gives an open project's preview the widest companion the resolver allows", () => {
    const open = shellDesignProjectOpened(
      shellClientSurfaceSelected(INITIAL_APP_SHELL, "design"),
      "p1"
    );
    const input = shellLayoutInput(open, 1600);
    expect(input.companion).toBe("browser");
    expect(input.companionWidth).toBe(Number.MAX_SAFE_INTEGER);
    const layout = resolveShellLayout(input);
    expect(layout.companion.chatWidth).toBe(SHELL_METRICS.companionChatMinWidth);
    const dragged = shellLayoutInput(
      { ...open, widths: { ...open.widths, designPreview: 500 } },
      1600
    );
    expect(dragged.companionWidth).toBe(500);
  });

  it("keeps the Design preview's dragged width apart from the chat browser's", () => {
    const open = shellDesignProjectOpened(
      shellClientSurfaceSelected(INITIAL_APP_SHELL, "design"),
      "p1"
    );
    expect(companionWidthColumn(open, "browser")).toBe("designPreview");
    expect(companionWidthColumn(open, "canvas")).toBe("canvas");
    const chatDragged = { ...open, widths: { ...open.widths, browser: 500 } };
    expect(shellLayoutInput(chatDragged, 1600).companionWidth).toBe(Number.MAX_SAFE_INTEGER);
    const chat = shellClientSurfaceSelected(chatDragged, "chat");
    expect(companionWidthColumn(chat, "browser")).toBe("browser");
  });

  it("keeps the open design project across a relaunch", () => {
    const storage = memoryStorage();
    persistSurface("design", storage);
    persistDesignProject("p1", storage);
    expect(initialAppShell(storage)).toMatchObject({
      designTab: true,
      designProjectId: "p1"
    });
    expect(shellCompanion(initialAppShell(storage))).toBe("browser");
    persistDesignProject(null, storage);
    expect(initialAppShell(storage).designProjectId).toBeNull();
  });

  it("knows whether the runtime serves the open project (not the one a switch left)", () => {
    expect(servesRoot("/p/a", "/p/a/")).toBe(true);
    expect(servesRoot("/p/a/chats/s1", "/p/a")).toBe(true);
    expect(servesRoot("C:\\p\\a", "C:/p/a")).toBe(true);
    expect(servesRoot("/p/ab", "/p/a")).toBe(false);
    expect(servesRoot("/p/b", "/p/a")).toBe(false);
    expect(servesRoot(undefined, "/p/a")).toBe(false);
  });

  it("brings the Chat tab forward on a handed-off project, and the Design tab on a new design", () => {
    const design = { ...INITIAL_APP_SHELL, surface: "chat" as const, designTab: true };
    const projects = [{ workspaceRoot: "/p/campaign" }, { workspaceRoot: "/p/d1", design: {} }];
    const chat = shellChatProjectOpened(design, "/p/campaign", projects);
    expect(clientSurfaceOf(chat)).toBe("chat");
    expect(chat.chatProjectRoot).toBe("/p/campaign");
    // A project without a folder still leaves the Design tab.
    expect(clientSurfaceOf(shellChatProjectOpened(design, undefined, projects))).toBe("chat");

    const opened = shellOpenedInDesign(chat, "d7");
    expect(clientSurfaceOf(opened)).toBe("design");
    expect(opened).toMatchObject({ designProjectId: "d7" });
    expect(shellCompanion(opened)).toBe("browser");
    expect(opened.chatProjectRoot).toBe("/p/campaign");
  });
});

describe("Design tab companion slot", () => {
  const design = shellClientSurfaceSelected(INITIAL_APP_SHELL, "design");
  const open = shellDesignProjectOpened(design, "p1");

  it("shows the open project's preview as the floor, with a canvas in front of it", () => {
    expect(shellCompanion(design), "no project, nothing beside the chat").toBe("none");
    expect(shellCompanion(open)).toBe("browser");
    const canvas = shellCanvasOpened(open, "s1", "artifacts/a/index.html");
    expect(shellCompanion(canvas)).toBe("canvas");
    // Closing the canvas returns to the preview, never to a chat-only layout.
    const closed = shellCanvasClosed(canvas, "s1");
    expect(shellCompanion(closed)).toBe("browser");
    expect(shellLayoutInput(closed, 1600).companion).toBe("browser");
    // The pin stays: reopening shows the same artifact in front again.
    expect(shellCompanion(shellCanvasOpened(closed, "s1"))).toBe("canvas");
  });

  it("cannot lose the preview: the browser toggle does nothing here", () => {
    expect(shellBrowserSet(open, false)).toBe(open);
    expect(shellBrowserSet(open, true)).toBe(open);
    expect(shellCompanion(shellBrowserSet(open, true))).toBe("browser");
  });

  it("leaves with the project or the tab; a canvas stays beside the overview", () => {
    const canvas = shellCanvasOpened(open, "s1", "artifacts/a/index.html");
    expect(shellCompanion(shellDesignProjectOpened(open, null))).toBe("none");
    expect(shellCompanion(shellDesignProjectOpened(canvas, null))).toBe("canvas");
    // The same canvas is the Chat tab's companion once the tab is left.
    expect(shellCompanion(shellClientSurfaceSelected(canvas, "chat"))).toBe("canvas");
    expect(shellCompanion(shellClientSurfaceSelected(open, "chat"))).toBe("none");
    expect(shellCompanion(shellClientSurfaceSelected(open, "code"))).toBe("none");
  });

  it("sizes the front canvas as a canvas and the floor as the preview", () => {
    const canvas = shellCanvasOpened(open, "s1", "artifacts/a/index.html");
    expect(shellLayoutInput(canvas, 1600).companionWidth).toBeUndefined();
    expect(shellLayoutInput(open, 1600).companionWidth).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("expands only the preview in front, and the expansion leaves with it", () => {
    const full = shellBrowserExpandedSet(open, true);
    expect(shellLayoutInput(full, 1600).companionExpanded).toBe(true);
    expect(
      shellBrowserExpandedSet(shellCanvasOpened(full, "s1", "a.html"), true).browserExpanded
    ).toBe(false);
    expect(shellBrowserExpandedSet(design, true), "no project: nothing to expand").toBe(design);
    expect(shellDesignProjectOpened(full, null).browserExpanded).toBe(false);
    expect(shellClientSurfaceSelected(full, "chat").browserExpanded).toBe(false);
  });

  it("keeps a chat browser out of the Design tab and back", () => {
    const chat = shellBrowserSet({ ...INITIAL_APP_SHELL, surface: "chat" }, true);
    expect(shellCompanion(chat)).toBe("browser");
    const entered = shellDesignProjectOpened(shellClientSurfaceSelected(chat, "design"), null);
    expect(shellCompanion(entered)).toBe("none");
    expect(shellCompanion(shellClientSurfaceSelected(entered, "chat"))).toBe("none");
  });

  it("leaves the Chat tab's canvas / browser rules as they were", () => {
    const chat = { ...INITIAL_APP_SHELL, surface: "chat" as const };
    expect(shellCompanion(chat)).toBe("none");
    const canvas = shellCanvasOpened(chat, "s1", "a.html");
    expect(shellCompanion(canvas)).toBe("canvas");
    expect(shellCompanion(shellCanvasClosed(canvas, "s1"))).toBe("none");
    expect(shellCompanion(shellBrowserSet(canvas, true))).toBe("browser");
  });
});
