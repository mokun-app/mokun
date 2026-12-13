// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useDesignProjectActions } from "./use-design-project-actions.js";

const project = {
  id: "p1",
  name: "Landing",
  workspaceRoot: "/x/p1",
  design: { outputType: "website", designSystem: "swiss", template: "hero" }
};

function harness(answer: unknown) {
  const executeRaw = vi.fn(async () => ({ kind: "ok" as const, result: answer }));
  const setError = vi.fn();
  const refreshProjects = vi.fn(async () => undefined);
  const hook = renderHook(() =>
    useDesignProjectActions({
      chatStore: { executeRaw } as never,
      theme: "light",
      projects: [project, { ...project, id: "p2" }],
      project,
      openProjectId: "p1",
      refreshProjects,
      setError,
      openProject: vi.fn()
    })
  );
  return { hook, executeRaw, setError, refreshProjects };
}

describe("useDesignProjectActions", () => {
  it("clears the design system with null and keeps it when the change names none", () => {
    const { hook, executeRaw } = harness({ project });
    act(() => hook.result.current.switchDesign({ designSystem: null }));
    expect(executeRaw).toHaveBeenLastCalledWith("updateChatProject", {
      id: "p1",
      design: { outputType: "website", template: "hero" }
    });
    act(() => hook.result.current.switchDesign({ template: "pricing" }));
    expect(executeRaw).toHaveBeenLastCalledWith("updateChatProject", {
      id: "p1",
      design: { outputType: "website", template: "pricing", designSystem: "swiss" }
    });
  });

  it("reports an id the runtime does not know instead of treating null as done", async () => {
    const { hook, setError, refreshProjects } = harness({ project: null });
    await act(async () => hook.result.current.toggleStar(project));
    expect(setError).toHaveBeenLastCalledWith("The design could not be starred.");
    expect(refreshProjects).not.toHaveBeenCalled();
  });

  it("shows the runtime's own reason for a failed action", async () => {
    const { hook, setError } = harness({
      success: false,
      error: "Das Design wurde nicht gefunden."
    });
    expect(hook.result.current.menus.layer).toBeNull();
    await act(async () => hook.result.current.toggleStar(project));
    expect(setError).toHaveBeenLastCalledWith(
      "The design could not be starred: Das Design wurde nicht gefunden."
    );
  });
});
