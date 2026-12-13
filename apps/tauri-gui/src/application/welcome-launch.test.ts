import { describe, expect, it } from "vitest";
import { initialAppShell, persistChatProjectLaunch, shellCompanion } from "./app-shell-store.js";
import { chatProjectToServe, clientSurfaceOf } from "./design-shell.js";
import { persistWelcomeLaunch } from "./welcome-launch.js";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key)
  };
}

// The projects the runtime lists once connected (`listProjects`).
const projects = [
  { id: "c1", workspaceRoot: "/projects/c1" },
  { id: "default-chat", workspaceRoot: "/mokun/Chat Workspace", isSharedChatSpace: true },
  { id: "d1", workspaceRoot: "/projects/d1", design: { outputType: "deck" } }
];

describe("start screen launch → the project the shell serves", () => {
  it("a design row opens the Design tab on that design", () => {
    const storage = memoryStorage();
    persistWelcomeLaunch({ surface: "design", designProjectId: "d1" }, storage);
    const shell = initialAppShell(storage);
    expect(clientSurfaceOf(shell)).toBe("design");
    expect(shell.designProjectId).toBe("d1");
    expect(shellCompanion(shell)).toBe("browser");
    expect(chatProjectToServe(shell, projects)).toEqual({ id: "d1", root: "/projects/d1" });
  });

  it("a chat row opens the Chat tab on that chat project", () => {
    const storage = memoryStorage();
    persistWelcomeLaunch({ surface: "chat", chatProjectRoot: "/projects/c1" }, storage);
    const shell = initialAppShell(storage);
    expect(clientSurfaceOf(shell)).toBe("chat");
    expect(shell.chatProjectRoot).toBe("/projects/c1");
    expect(chatProjectToServe(shell, projects)).toEqual({ id: "c1", root: "/projects/c1" });
  });

  it("the launch key is one-shot: cleared, a relaunch keeps the runtime's own pick", () => {
    const storage = memoryStorage();
    persistWelcomeLaunch({ surface: "chat", chatProjectRoot: "/projects/c1" }, storage);
    persistChatProjectLaunch(null, storage);
    const shell = initialAppShell(storage);
    expect(clientSurfaceOf(shell)).toBe("chat");
    expect(shell.chatProjectRoot).toBeNull();
    expect(chatProjectToServe(shell, projects)).toBeNull();
  });

  it("the cards open Chat's own pick and the Design start page", () => {
    const storage = memoryStorage();
    persistWelcomeLaunch({ surface: "design", designProjectId: "d1" }, storage);
    persistWelcomeLaunch({ surface: "design" }, storage);
    const design = initialAppShell(storage);
    expect(clientSurfaceOf(design)).toBe("design");
    expect(design.designProjectId).toBeNull();
    expect(chatProjectToServe(design, projects)).toBeNull();

    persistWelcomeLaunch({ surface: "chat", chatProjectRoot: "/projects/c1" }, storage);
    persistWelcomeLaunch({ surface: "chat" }, storage);
    expect(initialAppShell(storage).chatProjectRoot).toBeNull();
  });

  it("a design folder is never the Chat tab's project", () => {
    const storage = memoryStorage();
    persistWelcomeLaunch({ surface: "chat", chatProjectRoot: "/projects/d1" }, storage);
    expect(chatProjectToServe(initialAppShell(storage), projects)).toBeNull();
  });

  it("opening a code folder drops a pending chat pick and keeps the remembered design", () => {
    const storage = memoryStorage();
    persistWelcomeLaunch({ surface: "design", designProjectId: "d1" }, storage);
    persistWelcomeLaunch({ surface: "chat", chatProjectRoot: "/projects/c1" }, storage);
    persistWelcomeLaunch({ surface: "code" }, storage);
    const shell = initialAppShell(storage);
    expect(clientSurfaceOf(shell)).toBe("code");
    expect(shell.chatProjectRoot).toBeNull();
    expect(shell.designProjectId).toBe("d1");
  });
});
