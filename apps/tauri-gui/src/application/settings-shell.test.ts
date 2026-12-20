import { describe, expect, it } from "vitest";
import { INITIAL_APP_SHELL, type AppShellState } from "./app-shell-store.js";
import { sectionOf } from "./project-home.js";
import { appLanding, projectLanding } from "./settings-destination.js";
import { shellProjectPresented } from "./settings-shell.js";
describe("a project's settings in the Chat tab", () => {
  const chatTab = { ...INITIAL_APP_SHELL, surface: "chat" as const, designTab: false };
  it("open the project's home on the section the pane moved to, over no dialog", () => {
    const open: AppShellState = { ...chatTab, modal: { kind: "settings" } };
    const mcp = shellProjectPresented(open, "mcp", { id: "p1", shared: false });
    expect(mcp.modal).toBeNull();
    expect(mcp.chatDestination).toEqual({ page: "projectHome", projectId: "p1", tab: "settings" });
    expect(sectionOf(mcp.projectHomeSections, "p1", "settings")).toBe("mcp");
    const plain = shellProjectPresented(chatTab, null, { id: "p1", shared: false });
    expect(sectionOf(plain.projectHomeSections, "p1", "settings")).toBe("general");
    expect(
      shellProjectPresented(chatTab, "index", { id: "p1", shared: false }).chatDestination
    ).toMatchObject({ tab: "settings" });
  });

  it("open the shared space's Settings page instead of a home", () => {
    const pages = (["index", "memory", null] as const).map(
      (pane) =>
        shellProjectPresented(chatTab, pane, { id: "default-chat", shared: true }).settingsLanding
    );
    expect(pages).toEqual([appLanding("memory"), appLanding("memory"), appLanding("memory")]);
  });

  it("lead the shared space's skills and connectors to the app's own pages, over no dialog", () => {
    const open = { ...chatTab, modal: { kind: "settings" as const } };
    const skills = shellProjectPresented(open, "skills", { id: "default-chat", shared: true });
    expect(skills.modal).toBeNull();
    expect(skills.chatDestination).toEqual({ page: "skills" });
    const mcp = shellProjectPresented(open, "mcp", { id: "default-chat", shared: true });
    expect(mcp.chatDestination).toEqual({ page: "connectors" });
  });

  it("open the code workspace's home on the section of the pane, over no dialog", () => {
    const code = {
      ...INITIAL_APP_SHELL,
      surface: "code" as const,
      modal: { kind: "settings" as const }
    };
    const sub = shellProjectPresented(code, "subAgents", null, "/work/garden");
    expect(sub.modal).toBeNull();
    expect(sub.chatDestination).toEqual({
      page: "codeHome",
      root: "/work/garden",
      tab: "settings"
    });
    expect(sectionOf(sub.projectHomeSections, "/work/garden", "settings")).toBe("subAgents");
    const security = shellProjectPresented(code, "security", null, "/work/garden");
    expect(sectionOf(security.projectHomeSections, "/work/garden", "settings")).toBe("shell");
    const plain = shellProjectPresented(code, null, null, "/work/garden");
    expect(sectionOf(plain.projectHomeSections, "/work/garden", "settings")).toBe("general");
  });

  it("fall back to Settings without a workspace, and keep the window's group on the Design tab", () => {
    const code = shellProjectPresented({ ...INITIAL_APP_SHELL, surface: "code" }, "memory");
    expect(code.modal).toEqual({ kind: "settings" });
    expect(code.chatDestination).toBeNull();
    expect(code.settingsLanding).toEqual(projectLanding("memory"));
    const design = shellProjectPresented({ ...chatTab, designTab: true }, "mcp", {
      id: "p1",
      shared: false
    });
    expect(design.modal).toEqual({ kind: "settings" });
    expect(design.settingsLanding).toEqual(projectLanding("mcp"));
  });
});
