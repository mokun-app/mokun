import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { readProjectDocuments } from "../../chat/project-documents.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { IPC_COMPANION_METHODS } from "../method-risk-map.js";
import { handleProjectContextFilesAction } from "./project-context-files-processor.js";

function setup() {
  const root = makeTempDirSync("mokun-context-files-ipc-");
  fs.mkdirSync(path.join(root, "library", "plan"), { recursive: true });
  fs.writeFileSync(path.join(root, "library", "plan", "plan.md"), "# plan");
  const refreshWorkspaceSummary = vi.fn(() => "");
  const notifyWorkspaceFilesChanged = vi.fn();
  const broadcastSessionListUpdated = vi.fn();
  const deps = {
    resolveChatProjectRootById: (id: string) => (id === "p1" ? root : null),
    refreshWorkspaceSummary,
    notifyWorkspaceFilesChanged
  } as unknown as IpcServerDeps;
  const call = (params: unknown) =>
    handleProjectContextFilesAction(
      { deps, broadcastSessionListUpdated },
      "setChatProjectFileInContext",
      params
    );
  return {
    root,
    call,
    refreshWorkspaceSummary,
    notifyWorkspaceFilesChanged,
    broadcastSessionListUpdated
  };
}

describe("setChatProjectFileInContext", () => {
  it("marks and unmarks, refreshing the project's context only when something changed", () => {
    const s = setup();
    const ref = "library/plan/plan.md";

    expect(s.call({ id: "p1", ref, inContext: true })).toMatchObject({
      result: { success: true, inContext: true }
    });
    expect(readProjectDocuments(s.root)).toMatchObject([{ ref }]);
    expect(s.refreshWorkspaceSummary).toHaveBeenCalledWith(s.root);
    expect(s.broadcastSessionListUpdated).toHaveBeenCalledTimes(1);

    s.call({ id: "p1", ref, inContext: true });
    expect(s.refreshWorkspaceSummary).toHaveBeenCalledTimes(1);

    expect(s.call({ id: "p1", ref, inContext: false })).toMatchObject({
      result: { success: true, inContext: false }
    });
    expect(readProjectDocuments(s.root)).toEqual([]);
    expect(s.refreshWorkspaceSummary).toHaveBeenCalledTimes(2);
  });

  it("refuses an unknown project, a file outside the library and a missing flag", () => {
    const s = setup();
    expect(s.call({ id: "nope", ref: "library/plan/plan.md", inContext: true })).toMatchObject({
      result: { success: false, error: "project not found" }
    });
    expect(s.call({ id: "p1", ref: "library/plan/absent.md", inContext: true })).toMatchObject({
      result: { success: false }
    });
    expect(s.call({ id: "p1", ref: "library/plan/plan.md" })).toMatchObject({
      result: { success: false }
    });
    expect(readProjectDocuments(s.root)).toEqual([]);
  });

  it("is a host method and leaves every other method alone", () => {
    expect(IPC_COMPANION_METHODS.has("setChatProjectFileInContext")).toBe(false);
    const s = setup();
    expect(
      handleProjectContextFilesAction(
        { deps: {} as IpcServerDeps, broadcastSessionListUpdated: () => {} },
        "listChatFiles",
        {}
      )
    ).toEqual({ handled: false });
    expect(s.notifyWorkspaceFilesChanged).not.toHaveBeenCalled();
  });
});
