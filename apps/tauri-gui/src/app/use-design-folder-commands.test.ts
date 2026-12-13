// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useDesignFolderCommands } from "./use-design-folder-commands.js";

function harness(answers: Record<string, unknown> = {}) {
  const executeRaw = vi.fn(
    async (method: string) => answers[method] ?? { kind: "ok", result: { success: true } }
  );
  const refreshProjects = vi.fn(async () => undefined);
  const setError = vi.fn();
  const hook = renderHook(() =>
    useDesignFolderCommands({ chatStore: { executeRaw } as never, refreshProjects, setError })
  );
  return { hook, executeRaw, refreshProjects, setError };
}

describe("useDesignFolderCommands", () => {
  it("creates a folder and answers with its id, then re-reads the projects", async () => {
    const { hook, executeRaw, refreshProjects } = harness({
      createDesignFolder: {
        kind: "ok",
        result: { success: true, folder: { id: "f1", name: "Brand X" } }
      }
    });
    let id: string | null = null;
    await act(async () => {
      id = await hook.result.current.create({ name: "Brand X", designSystem: "editorial" });
    });
    expect(id).toBe("f1");
    expect(executeRaw).toHaveBeenCalledWith("createDesignFolder", {
      name: "Brand X",
      designSystem: "editorial"
    });
    expect(refreshProjects).toHaveBeenCalledTimes(1);
  });

  it("sends each edit to its method", async () => {
    const { hook, executeRaw } = harness();
    await act(async () => {
      await hook.result.current.rename("f1", "Autumn");
      await hook.result.current.setPinned("f1", true);
      await hook.result.current.setDesignSystem("f1", null);
      await hook.result.current.remove("f1");
      await hook.result.current.moveDesign("d1", null);
      await hook.result.current.moveDesign("d1", "f2");
    });
    expect(executeRaw.mock.calls).toEqual([
      ["updateDesignFolder", { id: "f1", name: "Autumn" }],
      ["updateDesignFolder", { id: "f1", pinned: true }],
      ["updateDesignFolder", { id: "f1", designSystem: null }],
      ["deleteDesignFolder", { id: "f1" }],
      ["moveDesignToFolder", { id: "d1", folderId: null }],
      ["moveDesignToFolder", { id: "d1", folderId: "f2" }]
    ]);
  });

  it("asks a design with its own system to follow the folder's again", async () => {
    const { hook, executeRaw } = harness();
    await act(async () => {
      await hook.result.current.useFolderSystem({
        id: "d1",
        name: "Landing",
        design: {
          outputType: "website",
          template: "saas",
          designSystem: "acme",
          ownDesignSystem: true
        }
      });
    });
    expect(executeRaw).toHaveBeenCalledWith("updateChatProject", {
      id: "d1",
      design: { outputType: "website", template: "saas", ownDesignSystem: false }
    });
  });

  it("words a refusal with the runtime's reason and does not re-read the projects", async () => {
    const { hook, setError, refreshProjects } = harness({
      moveDesignToFolder: { kind: "ok", result: { success: false, error: "unknown design folder" } }
    });
    let moved = true;
    await act(async () => {
      moved = await hook.result.current.moveDesign("d1", "gone");
    });
    expect(moved).toBe(false);
    expect(setError).toHaveBeenLastCalledWith(
      "The design could not be moved: unknown design folder"
    );
    expect(refreshProjects).not.toHaveBeenCalled();
  });

  it("reports a failed transport as the failure, and a missing folder as not created", async () => {
    const { hook, setError } = harness({
      createDesignFolder: { kind: "error", message: "not available" }
    });
    let id: string | null = "unset";
    await act(async () => {
      id = await hook.result.current.create({ name: "X" });
    });
    expect(id).toBeNull();
    expect(setError).toHaveBeenLastCalledWith("The project could not be created: not available");
  });
});
