import { describe, expect, it } from "vitest";
import { INITIAL_APP_SHELL, type AppShellState } from "./app-shell-store.js";
import { sectionOf } from "./project-home.js";
import { appLanding } from "./settings-destination.js";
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
    const shared = shellProjectPresented(chatTab, "skills", { id: "default-chat", shared: true });
    expect(shared.modal).toEqual({ kind: "settings" });
    expect(shared.settingsLanding).toEqual(appLanding("skills"));
    expect(shared.chatDestination).toBeNull();
    const pages = (["mcp", "index", "memory", null] as const).map(
      (pane) =>
        shellProjectPresented(chatTab, pane, { id: "default-chat", shared: true }).settingsLanding
    );
    expect(pages).toEqual([
      appLanding("connectors"),
      appLanding("memory"),
      appLanding("memory"),
      appLanding("memory")
    ]);
  });

  it("keep Settings and its project group in Code and the Design tab", () => {
    const code = shellProjectPresented({ ...INITIAL_APP_SHELL, surface: "code" }, "memory", {
      id: "p1",
      shared: false
    });
    expect(code.modal).toEqual({ kind: "settings" });
    expect(code.chatDestination).toBeNull();
    const design = shellProjectPresented({ ...chatTab, designTab: true }, "mcp", {
      id: "p1",
      shared: false
    });
    expect(design.modal).toEqual({ kind: "settings" });
  });
});
