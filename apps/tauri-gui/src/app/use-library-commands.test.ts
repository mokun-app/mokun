// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ChatStore, ChatStoreView } from "../application/chat-store.js";
import { INITIAL_APP_SHELL, type AppShellState } from "../application/app-shell-store.js";
import { useLibraryCommands, type LibraryCommandsInput } from "./use-library-commands.js";
import type { LibraryEntry } from "../features/library/library-model.js";

const base = { absolutePath: "/p/x", size: 1, modifiedAt: 1, projectId: "p1" };
const here: LibraryEntry = { ...base, path: "artifacts/a.md", area: "session", sessionId: "s1" };
const other: LibraryEntry = { ...base, path: "artifacts/b.md", area: "session", sessionId: "s2" };
const away: LibraryEntry = {
  ...base,
  path: "artifacts/c.md",
  area: "session",
  sessionId: "s7",
  projectId: "p2"
};
const kept: LibraryEntry = { ...base, path: "library/deck/deck.md", area: "library" };

function view(revision = 0): ChatStoreView {
  return {
    connection: "ready",
    focusedSessionId: "s1",
    stream: { workspaceFilesRevision: revision }
  } as unknown as ChatStoreView;
}

function setup(overrides: Partial<LibraryCommandsInput> = {}) {
  const executeRaw = vi.fn((method: string) =>
    Promise.resolve(
      method === "listProjectArtifacts"
        ? {
            kind: "ok",
            id: "1",
            result: {
              success: true,
              scope: "project",
              projects: [{ id: "p1", name: "Alpha", libraryRoot: "/p/library" }],
              truncated: false,
              entries: [here, other, away, kept]
            }
          }
        : { kind: "ok", id: "2", result: { success: true } }
    )
  );
  let shell: AppShellState = { ...INITIAL_APP_SHELL, surface: "chat" };
  const input: LibraryCommandsInput = {
    chatStore: { executeRaw } as unknown as ChatStore,
    view: view(),
    active: true,
    activeProjectId: "p1",
    projects: [
      { id: "p1", name: "Alpha", workspaceRoot: "/projects/alpha" },
      { id: "p2", name: "Beta", workspaceRoot: "/projects/beta" }
    ],
    setShell: (update) => {
      shell = typeof update === "function" ? update(shell) : update;
    },
    selectSession: vi.fn().mockResolvedValue(undefined),
    openChatProject: vi.fn(),
    openCanvas: vi.fn(),
    openPath: vi.fn(),
    loader: null,
    leave: vi.fn(),
    ...overrides
  };
  const hook = renderHook((props: LibraryCommandsInput) => useLibraryCommands(props), {
    initialProps: input
  });
  return { hook, input, executeRaw, shell: () => shell };
}

describe("useLibraryCommands", () => {
  it("lists every project, whatever chat project is active, and reloads on a files revision", async () => {
    const { hook, input, executeRaw } = setup();
    await waitFor(() => expect(hook.result.current.listing?.entries).toHaveLength(4));
    expect(executeRaw).toHaveBeenCalledWith("listProjectArtifacts", { scope: "all" });
    const listings = () =>
      executeRaw.mock.calls.filter(([method]) => method === "listProjectArtifacts").length;
    hook.rerender({ ...input, view: view(1) });
    await waitFor(() => expect(listings()).toBe(2));
    hook.rerender({ ...input, view: view(1), activeProjectId: "p2" });
    await act(async () => undefined);
    expect(listings()).toBe(2);
  });

  it("lists the deleted files of the project chip, and none once it is cleared", async () => {
    const { hook, executeRaw } = setup();
    await waitFor(() => expect(hook.result.current.listing).not.toBeNull());
    expect(executeRaw).not.toHaveBeenCalledWith("listDeletedProjectFiles", expect.anything());
    act(() => hook.result.current.projectFilter?.onSelect("p2"));
    await waitFor(() =>
      expect(executeRaw).toHaveBeenCalledWith("listDeletedProjectFiles", { projectId: "p2" })
    );
    expect(hook.result.current.projectFilter?.selected).toBe("p2");
    act(() => hook.result.current.projectFilter?.onSelect(null));
    expect(hook.result.current.projectFilter?.selected).toBeNull();
  });

  it("lists only the project a home names, with no project chips", async () => {
    const { hook, executeRaw } = setup({ listedProjectId: "p2" });
    await waitFor(() => expect(hook.result.current.listing?.entries).toHaveLength(4));
    expect(hook.result.current.projectFilter).toBeUndefined();
    expect(executeRaw).toHaveBeenCalledWith("listProjectArtifacts", {
      scope: "project",
      projectId: "p2"
    });
  });

  it("does not list while the page is off screen", () => {
    const { executeRaw } = setup({ active: false });
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("opens beside the displayed chat, in another chat, or another project's chat", async () => {
    const { hook, input, executeRaw, shell } = setup();
    await waitFor(() => expect(hook.result.current.listing).not.toBeNull());
    act(() => hook.result.current.onOpen(here));
    expect(input.leave).toHaveBeenCalled();
    expect(input.openCanvas).toHaveBeenCalledWith("artifacts/a.md");

    await act(async () => hook.result.current.onOpen(other));
    expect(shell()).toMatchObject({ canvasSessionId: "s2", canvasPath: "artifacts/b.md" });
    expect(input.selectSession).toHaveBeenCalledWith("s2");

    await act(async () => hook.result.current.onOpen(away));
    expect(executeRaw).toHaveBeenCalledWith("openChatProject", {
      projectId: "p2",
      sessionId: "s7"
    });
    await waitFor(() =>
      expect(input.openChatProject).toHaveBeenCalledWith("/projects/beta", "Beta")
    );
  });
});
