// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ChatStore } from "../application/chat-store.js";
import { currentToast, dismissToast } from "../application/toast-store.js";
import type { LibraryEntry } from "../features/library/library-model.js";
import type { ProjectGrantActions } from "./project-grant-actions.js";
import {
  addRefusalLine,
  useProjectFilesActions,
  type ProjectFilesActionsInput
} from "./use-project-files-actions.js";

const base = { absolutePath: "/p/x", size: 1, modifiedAt: 1, projectId: "p1" };
const made: LibraryEntry = {
  ...base,
  path: "artifacts/plan/index.html",
  area: "session",
  sessionId: "s1"
};
const kept: LibraryEntry = { ...base, path: "library/plan/index.html", area: "library" };
const document: LibraryEntry = { ...base, path: "documents/brief.pdf", area: "document" };

type Answer = Record<string, unknown>;

function setup(answers: Record<string, Answer | ((params: unknown) => Answer)> = {}) {
  const executeRaw = vi.fn((method: string, params: unknown) => {
    const answer = answers[method] ?? { success: true };
    const result = typeof answer === "function" ? answer(params) : answer;
    return Promise.resolve({ kind: "ok", id: "1", result });
  });
  const reload = vi.fn().mockResolvedValue(undefined);
  const input: ProjectFilesActionsInput = {
    chatStore: { executeRaw } as unknown as ChatStore,
    projectId: "p1",
    mergeProjectIds: [],
    active: true,
    ready: true,
    filesRevision: 0,
    reload
  };
  const hook = renderHook((props: ProjectFilesActionsInput) => useProjectFilesActions(props), {
    initialProps: input
  });
  const calls = (method: string) =>
    executeRaw.mock.calls.filter(([name]) => name === method).map(([, params]) => params);
  return { hook, executeRaw, reload, calls };
}

afterEach(() => dismissToast());

describe("useProjectFilesActions", () => {
  it("keeps a chat's file through its chat and reloads", async () => {
    const { hook, calls, reload } = setup({
      promoteChatArtifact: { success: true, path: "library/plan/index.html" }
    });
    await act(async () => hook.result.current.onKeep(made));
    expect(calls("promoteChatArtifact")).toEqual([
      { sessionId: "s1", path: "artifacts/plan/index.html" }
    ]);
    expect(currentToast()?.text).toBe("Saved.");
    expect(reload).toHaveBeenCalled();
  });

  it("keeps first, then marks the kept place In context", async () => {
    const { hook, executeRaw, calls } = setup({
      promoteChatArtifact: { success: true, path: "library/plan/index.html" }
    });
    await act(async () => hook.result.current.onKeepAndContext(made));
    expect(
      executeRaw.mock.calls.map(([method]) => method).filter((m) => m !== "listDeletedProjectFiles")
    ).toEqual(["promoteChatArtifact", "setChatProjectFileInContext"]);
    expect(calls("setChatProjectFileInContext")).toEqual([
      { id: "p1", ref: "library/plan/index.html", inContext: true }
    ]);
    expect(currentToast()?.text).toBe("Saved and added to context.");
  });

  it("leaves the file kept and shows the runtime's reason when the context step is refused", async () => {
    const { hook, calls } = setup({
      promoteChatArtifact: { success: true, path: "library/plan/index.html" },
      setChatProjectFileInContext: { success: false, error: "Too many documents (50)." }
    });
    await act(async () => hook.result.current.onKeepAndContext(made));
    expect(calls("promoteChatArtifact")).toHaveLength(1);
    expect(currentToast()).toMatchObject({ text: "Too many documents (50).", isError: true });
  });

  it("shows the runtime's refusal of a keep as it is", async () => {
    const { hook } = setup({ promoteChatArtifact: { success: false, error: "Chat is busy." } });
    await act(async () => hook.result.current.onKeep(made));
    expect(currentToast()).toMatchObject({ text: "Chat is busy.", isError: true });
  });

  it("takes a file out of context and removes an older document copy by its stored path", async () => {
    const { hook, calls } = setup();
    await act(async () => hook.result.current.onSetInContext(kept, false));
    expect(calls("setChatProjectFileInContext")).toEqual([
      { id: "p1", ref: "library/plan/index.html", inContext: false }
    ]);
    await act(async () => hook.result.current.onSetInContext(document, false));
    expect(calls("removeChatProjectDocument")).toEqual([
      { id: "p1", storedPath: "documents/brief.pdf" }
    ]);
  });

  it("deletes the kept folder through the chat and offers Undo with the deleted id", async () => {
    const { hook, calls } = setup({
      removeChatLibraryEntry: { success: true, deletedId: "del-1" },
      restoreDeletedProjectFile: { success: true, path: "library/plan/index.html" }
    });
    await act(async () => hook.result.current.onDelete(kept, "s1"));
    expect(calls("removeChatLibraryEntry")).toEqual([{ sessionId: "s1", path: "library/plan" }]);
    const toast = currentToast();
    expect(toast?.text).toBe("Deleted “index.html”");
    expect(toast?.action?.title).toBe("Undo");
    await act(async () => toast?.action?.run());
    expect(calls("restoreDeletedProjectFile")).toEqual([{ projectId: "p1", id: "del-1" }]);
    expect(currentToast()?.text).toBe("Restored.");
  });

  it("says when a restore got a new name because the old one was taken", async () => {
    const { hook } = setup({
      restoreDeletedProjectFile: { success: true, path: "library/plan-2/index.html", renamed: true }
    });
    await act(async () =>
      hook.result.current.onRestore({
        id: "d1",
        ref: "library/plan",
        name: "plan",
        deletedAt: 1,
        expiresAt: 2
      })
    );
    expect(currentToast()?.text).toBe("Restored as “index.html” — the old name was taken.");
  });

  it("lists the deleted store and erases one entry for good", async () => {
    const { hook, calls } = setup({
      listDeletedProjectFiles: {
        success: true,
        entries: [
          {
            id: "d1",
            ref: "library/plan",
            name: "plan",
            deletedAt: "2031-01-01T10:00:00.000Z",
            expiresAt: "2031-01-31T10:00:00.000Z",
            keptBy: "s1"
          }
        ]
      }
    });
    await waitFor(() => expect(hook.result.current.deleted).toHaveLength(1));
    expect(hook.result.current.deleted[0]).toMatchObject({
      id: "d1",
      expiresAt: Date.parse("2031-01-31T10:00:00.000Z"),
      keptBy: "s1"
    });
    await act(async () => hook.result.current.onPurge(hook.result.current.deleted[0]!));
    expect(calls("purgeDeletedProjectFile")).toEqual([{ projectId: "p1", id: "d1" }]);
  });

  it("merges older copies once per project and counts the ones that differ", async () => {
    const executeRaw = vi.fn((method: string) =>
      Promise.resolve({
        kind: "ok",
        id: "1",
        result:
          method === "mergeChatLibraryCopies"
            ? { success: true, merged: 1, differing: [{}, {}] }
            : { success: true, entries: [] }
      })
    );
    const reload = vi.fn().mockResolvedValue(undefined);
    const input: ProjectFilesActionsInput = {
      chatStore: { executeRaw } as unknown as ChatStore,
      projectId: "merge-p",
      mergeProjectIds: ["merge-p"],
      active: true,
      ready: true,
      filesRevision: 0,
      reload
    };
    const merges = () => executeRaw.mock.calls.filter(([m]) => m === "mergeChatLibraryCopies");
    const first = renderHook(() => useProjectFilesActions(input));
    await waitFor(() => expect(first.result.current.differingCopies).toBe(2));
    expect(reload).toHaveBeenCalled();
    // The ledger remembers it: the next time the list opens, the project is not asked again.
    const again = renderHook(() => useProjectFilesActions(input));
    await waitFor(() => expect(again.result.current.differingCopies).toBe(2));
    expect(merges()).toHaveLength(1);
  });

  it("adds files through the grants of the home and words what was refused", async () => {
    const grants = {
      addLibraryFiles: vi.fn().mockResolvedValue({
        added: 1,
        refusals: [{ name: "big.zip", reason: "More than 25 MB." }]
      }),
      addDroppedLibraryFiles: vi.fn().mockResolvedValue({ added: 0, refusals: [] })
    } as unknown as ProjectGrantActions;
    const executeRaw = vi
      .fn()
      .mockResolvedValue({ kind: "ok", id: "1", result: { success: true, entries: [] } });
    const chatStore = { executeRaw } as unknown as ChatStore;
    const reload = vi.fn().mockResolvedValue(undefined);
    const hook = renderHook(() =>
      useProjectFilesActions({
        chatStore,
        projectId: "p1",
        mergeProjectIds: [],
        active: true,
        ready: true,
        filesRevision: 0,
        reload,
        grants
      })
    );
    await act(async () => hook.result.current.onAddFiles?.());
    expect(grants.addLibraryFiles).toHaveBeenCalledWith("p1");
    expect(currentToast()).toMatchObject({
      text: "“big.zip” was not added: More than 25 MB.",
      isError: true
    });
  });

  it("has no add action without the native grants or without a project", () => {
    const { hook } = setup();
    expect(hook.result.current.onAddFiles).toBeUndefined();
    expect(hook.result.current.onDropGrants).toBeUndefined();
  });
});

describe("addRefusalLine", () => {
  it("names one refused file, and the first reason of several", () => {
    expect(addRefusalLine({ added: 2, refusals: [] })).toBeNull();
    expect(addRefusalLine({ added: 0, refusals: [{ name: "a", reason: "Missing." }] })).toBe(
      "“a” was not added: Missing."
    );
    expect(
      addRefusalLine({
        added: 0,
        refusals: [
          { name: "a", reason: "Too big." },
          { name: "b", reason: "Missing." }
        ]
      })
    ).toBe("Some files were not added: Too big.");
  });
});
