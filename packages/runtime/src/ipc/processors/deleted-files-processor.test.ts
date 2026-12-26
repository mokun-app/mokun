import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { chatProjectLibraryRoot } from "../../workspace/chat-session-layout.js";
import { removeChatLibraryEntry } from "../../chat/library-remove.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { IPC_COMPANION_METHODS } from "../method-risk-map.js";
import { handleDeletedFilesAction } from "./deleted-files-processor.js";

function setup() {
  const root = makeTempDirSync("mokun-deleted-files-ipc-");
  const library = chatProjectLibraryRoot(root);
  fs.mkdirSync(path.join(library, "plan"), { recursive: true });
  fs.writeFileSync(path.join(library, "plan", "plan.md"), "# plan");
  const notify = vi.fn();
  const deps = {
    workspaceRoot: root,
    listProjects: () => [{ id: "p1", name: "P", workspaceRoot: root }],
    notifyWorkspaceFilesChanged: notify
  } as unknown as IpcServerDeps;
  return { root, library, deps, notify };
}

describe("deleted project files over IPC", () => {
  it("lists a deleted entry with its expiry, restores it and refuses a second restore", () => {
    const s = setup();
    const record = removeChatLibraryEntry(s.root, "sess-a", "library/plan/plan.md");

    const listed = handleDeletedFilesAction({ deps: s.deps }, "listDeletedProjectFiles", {
      projectId: "p1"
    });
    const entries = (listed as { result: { entries: Array<Record<string, unknown>> } }).result
      .entries;
    expect(entries).toMatchObject([{ id: record.id, ref: "library/plan", name: "plan" }]);
    expect(Date.parse(String(entries[0]!.expiresAt))).toBeGreaterThan(
      Date.parse(String(entries[0]!.deletedAt))
    );
    expect(entries[0]).not.toHaveProperty("keptMoves");

    const restored = handleDeletedFilesAction({ deps: s.deps }, "restoreDeletedProjectFile", {
      id: record.id
    });
    expect(restored.handled && restored.result).toMatchObject({
      success: true,
      path: "library/plan",
      renamed: false
    });
    expect(fs.readFileSync(path.join(s.library, "plan", "plan.md"), "utf8")).toBe("# plan");
    expect(s.notify).toHaveBeenCalled();
    const again = handleDeletedFilesAction({ deps: s.deps }, "restoreDeletedProjectFile", {
      id: record.id
    });
    expect(again.handled && again.result).toMatchObject({ success: false });
  });

  it("purges one entry, answers an unknown project and leaves other methods alone", () => {
    const s = setup();
    const record = removeChatLibraryEntry(s.root, "sess-a", "library/plan/plan.md");
    const purge = (id: string) =>
      handleDeletedFilesAction({ deps: s.deps }, "purgeDeletedProjectFile", { id });
    expect(purge(record.id)).toMatchObject({ result: { success: true } });
    expect(purge(record.id)).toMatchObject({ result: { success: false } });
    expect(
      handleDeletedFilesAction({ deps: s.deps }, "listDeletedProjectFiles", {
        projectId: "nope"
      })
    ).toMatchObject({ result: { success: false } });
    expect(handleDeletedFilesAction({ deps: s.deps }, "listChatFiles", {})).toEqual({
      handled: false
    });
  });

  it("is not a companion method", () => {
    for (const method of [
      "listDeletedProjectFiles",
      "restoreDeletedProjectFile",
      "purgeDeletedProjectFile"
    ]) {
      expect(IPC_COMPANION_METHODS.has(method)).toBe(false);
    }
  });
});
