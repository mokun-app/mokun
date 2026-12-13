// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { ChatStore } from "../application/chat-store.js";
import {
  isLiveRuntimeProject,
  useProjectCommands,
  type ProjectRuntimeContext
} from "./use-project-commands.js";

const LIVE_ROOT = "/data/Chat Projects/Projects/alpha";

const PROJECTS = [
  { id: "alpha", name: "Alpha", workspaceRoot: LIVE_ROOT, designSystem: "minimal" },
  { id: "beta", name: "Beta", workspaceRoot: "/data/Chat Projects/Projects/beta" }
];

function fakeStore(): { store: ChatStore; executeRaw: ReturnType<typeof vi.fn> } {
  const executeRaw = vi.fn((method: string) => {
    switch (method) {
      case "listProjects":
        return Promise.resolve({
          kind: "ok",
          id: "1",
          result: {
            projects: PROJECTS,
            designFolders: [{ id: "f1", name: "Brand X", createdAt: 1 }, { nope: true }]
          }
        });
      case "getDesignPack":
        return Promise.resolve({
          kind: "ok",
          id: "5",
          result: {
            available: true,
            outputTypes: [],
            templates: [],
            designSystems: [
              { id: "minimal", title: "Minimal", category: "", summary: "", swatches: [] }
            ]
          }
        });
      case "updateChatProject":
        return Promise.resolve({ kind: "ok", id: "2", result: { project: { id: "alpha" } } });
      case "removeChatProjectDocument":
      case "removeChatProjectReadOnlyPath":
        return Promise.resolve({ kind: "ok", id: "3", result: { success: true } });
      default:
        return Promise.resolve({ kind: "ok", id: "4", result: {} });
    }
  });
  return { store: { executeRaw } as unknown as ChatStore, executeRaw };
}

async function renderLoaded(runtime: Partial<ProjectRuntimeContext> = {}) {
  const { store } = fakeStore();
  const refreshWorkspaceSummary = vi.fn().mockResolvedValue(true);
  const hook = renderHook(() =>
    useProjectCommands(store, {
      surface: "chat",
      connection: "ready",
      liveWorkspaceRoot: LIVE_ROOT,
      refreshWorkspaceSummary,
      ...runtime
    })
  );
  await act(() => hook.result.current.refreshProjects());
  return { hook, refreshWorkspaceSummary };
}

describe("isLiveRuntimeProject", () => {
  const live = { surface: "chat", connection: "ready", liveWorkspaceRoot: LIVE_ROOT } as const;

  it("matches the project the running chat runtime serves", () => {
    expect(isLiveRuntimeProject(PROJECTS[0], live)).toBe(true);
  });

  it("rejects other projects, the code surface, a down runtime and unknown ids", () => {
    expect(isLiveRuntimeProject(PROJECTS[1], live)).toBe(false);
    expect(isLiveRuntimeProject(PROJECTS[0], { ...live, surface: "code" })).toBe(false);
    expect(isLiveRuntimeProject(PROJECTS[0], { ...live, connection: "connecting" })).toBe(false);
    expect(isLiveRuntimeProject(undefined, live)).toBe(false);
    expect(isLiveRuntimeProject({ id: "x", name: "X" }, { ...live, liveWorkspaceRoot: null })).toBe(
      false
    );
  });
});

describe("useProjectCommands design system", () => {
  it("carries a project's choice in its summary and loads the catalog on demand", async () => {
    const { hook } = await renderLoaded();
    expect(hook.result.current.projects[0]).toMatchObject({ id: "alpha", designSystem: "minimal" });
    expect(hook.result.current.projects[1]?.designSystem).toBeUndefined();
    const systems = await hook.result.current.loadDesignSystems();
    expect(systems.map((system) => system.id)).toEqual(["minimal"]);
  });
});

describe("useProjectCommands live-runtime refresh", () => {
  it("refreshes the workspace summary after mutating the active project", async () => {
    const { hook, refreshWorkspaceSummary } = await renderLoaded();

    await act(() => hook.result.current.updateProject({ id: "alpha", name: "Alpha 2" }));
    await act(() => hook.result.current.removeProjectDocument("alpha", "docs/a.md"));
    await act(() => hook.result.current.removeProjectReadOnlyPath("alpha", "/data/ref"));

    expect(refreshWorkspaceSummary).toHaveBeenCalledTimes(3);
  });

  it("does not refresh for an inactive project or off the chat surface", async () => {
    const inactive = await renderLoaded();
    await act(() => inactive.hook.result.current.updateProject({ id: "beta", pinned: true }));
    expect(inactive.refreshWorkspaceSummary).not.toHaveBeenCalled();

    const code = await renderLoaded({ surface: "code" });
    await act(() => code.hook.result.current.updateProject({ id: "alpha", pinned: true }));
    expect(code.refreshWorkspaceSummary).not.toHaveBeenCalled();
  });

  it("does not refresh when the mutation fails", async () => {
    const { store, executeRaw } = fakeStore();
    executeRaw.mockImplementation((method: string) =>
      Promise.resolve(
        method === "listProjects"
          ? { kind: "ok", id: "1", result: { projects: PROJECTS } }
          : { kind: "ok", id: "2", result: { success: false, error: "nope" } }
      )
    );
    const refreshWorkspaceSummary = vi.fn().mockResolvedValue(true);
    const { result } = renderHook(() =>
      useProjectCommands(store, {
        surface: "chat",
        connection: "ready",
        liveWorkspaceRoot: LIVE_ROOT,
        refreshWorkspaceSummary
      })
    );
    await act(() => result.current.refreshProjects());

    await act(() => result.current.removeProjectDocument("alpha", "docs/a.md"));
    await act(() => result.current.removeProjectReadOnlyPath("alpha", "/data/ref"));

    expect(refreshWorkspaceSummary).not.toHaveBeenCalled();
  });

  it("reads the design folders listed beside the projects", async () => {
    const { hook } = await renderLoaded();
    expect(hook.result.current.designFolders.map((folder) => folder.id)).toEqual(["f1"]);
  });
});
