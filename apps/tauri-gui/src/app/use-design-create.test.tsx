// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { commandOutcomeOf } from "../application/command-outcome.js";
import { useDesignCreate } from "./use-design-create.js";

function harness(
  answers: Record<string, unknown>,
  extra: {
    briefFiles?: Parameters<typeof useDesignCreate>[0]["briefFiles"];
    forgetSystemPictures?: (id: string) => void;
  } = {}
) {
  const executeRaw = vi.fn(
    async (method: string, _params?: unknown) => answers[method] ?? { kind: "ok", result: {} }
  );
  const openProject = vi.fn();
  const refreshProjects = vi.fn(async () => undefined);
  const hook = renderHook(
    (props: { openProjectId: string | null }) =>
      useDesignCreate({
        chatStore: {
          executeRaw,
          command: async (method: string, params?: unknown) =>
            commandOutcomeOf((await executeRaw(method, params)) as never)
        } as never,
        connectionId: "c1",
        openProjectId: props.openProjectId,
        refreshProjects,
        reloadPack: async () => undefined,
        openProject,
        ...extra
      }),
    { initialProps: { openProjectId: null as string | null } }
  );
  return { hook, executeRaw, openProject };
}

describe("useDesignCreate", () => {
  it("shows the runtime's reason when the project is not created", async () => {
    const { hook, openProject } = harness({
      createChatProject: { kind: "error", message: "unknown design system “acme”" }
    });
    let id: string | null = "unset";
    await act(async () => {
      id = await hook.result.current.create({ brief: "Site", outputType: "website" });
    });
    expect(id).toBe(null);
    expect(hook.result.current.error).toBe("unknown design system “acme”");
    expect(openProject).not.toHaveBeenCalled();
  });

  it("renames a system, and reports a refusal with its reason", async () => {
    const forget = vi.fn();
    const { hook, executeRaw } = harness({
      renameDesignSystem: { kind: "ok", result: { success: true } }
    });
    let ok = false;
    await act(async () => {
      ok = await hook.result.current.renameDesignSystem("own", "Brand");
    });
    expect(ok).toBe(true);
    expect(executeRaw).toHaveBeenCalledWith("renameDesignSystem", { id: "own", title: "Brand" });

    const refused = harness(
      { renameDesignSystem: { kind: "ok", result: { success: false, error: "name_required" } } },
      { forgetSystemPictures: forget }
    );
    await act(async () => {
      ok = await refused.hook.result.current.renameDesignSystem("own", " ");
    });
    expect(ok).toBe(false);
    expect(refused.hook.result.current.error).toBe("name_required");
    // A refused rename changed nothing: the catalog keeps its pictures.
    expect(forget).not.toHaveBeenCalled();

    const accepted = harness(
      { renameDesignSystem: { kind: "ok", result: { success: true } } },
      { forgetSystemPictures: forget }
    );
    await act(async () => {
      await accepted.hook.result.current.renameDesignSystem("own", "Brand");
    });
    expect(forget).toHaveBeenCalledWith("own");
  });

  it("names each file the runtime refused, with its reason", async () => {
    const attach = vi
      .fn()
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: false, error: "larger than 25 MB" });
    const { hook } = harness(
      { createChatProject: { kind: "ok", result: { project: { id: "p1" } } } },
      { briefFiles: { pick: async () => [], attach } }
    );
    await act(async () => {
      await hook.result.current.create({
        brief: "Site",
        outputType: "website",
        files: [
          { grantId: "g1", name: "a.png" },
          { grantId: "g2", name: "b.mov" }
        ]
      });
    });
    // The notes show in the bar of the project that opens.
    hook.rerender({ openProjectId: "p1" });
    expect(hook.result.current.error).toBe("Not sent with the brief: b.mov (larger than 25 MB)");
  });

  it("keeps an error with the screen it came from", async () => {
    const { hook } = harness({
      createChatProject: { kind: "error", message: "No space" },
      removeDesignSystem: { kind: "ok", result: { success: false, error: "In use" } }
    });
    await act(async () => {
      await hook.result.current.create({ brief: "Site", outputType: "website" });
    });
    expect(hook.result.current.error).toBe("No space");
    // The same line is not carried into a design that opens afterwards.
    hook.rerender({ openProjectId: "p9" });
    expect(hook.result.current.error).toBe(null);
    hook.rerender({ openProjectId: null });
    expect(hook.result.current.error).toBe("No space");
    // Notes of a host-created project belong to that project.
    await act(async () => hook.result.current.adopt("p2", ["Skipped big.fig"]));
    expect(hook.result.current.error).toBe(null);
    hook.rerender({ openProjectId: "p2" });
    expect(hook.result.current.error).toBe("Skipped big.fig");
  });

  it("shows why a system was not removed", async () => {
    const { hook } = harness({
      removeDesignSystem: { kind: "ok", result: { success: false, error: "In use" } }
    });
    await act(async () => hook.result.current.removeDesignSystem("acme"));
    expect(hook.result.current.error).toBe("In use");
  });

  it("creates the design in its folder", async () => {
    const { hook, executeRaw } = harness({
      createChatProject: { kind: "ok", result: { project: { id: "p1" } } }
    });
    await act(async () => {
      await hook.result.current.create({
        brief: "Site",
        outputType: "website",
        folderId: "f1"
      });
    });
    expect(executeRaw).toHaveBeenCalledWith(
      "createChatProject",
      expect.objectContaining({ design: { outputType: "website", folderId: "f1" } })
    );
  });
});
