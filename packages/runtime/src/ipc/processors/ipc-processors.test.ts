import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { AgentStore } from "../../agent/store/agent-store.js";
import { handleAttachmentAction } from "./attachment-processor.js";
import { handleBackupAction } from "./backup-processor.js";
import { handleGenerationAction } from "./generation-processor.js";
import { handleInteractionAction } from "./interaction-processor.js";
import { handleMcpAction } from "./mcp-processor.js";
import { handleMemoryAction } from "./memory-processor.js";
import { defaultSettings } from "../../settings/default-settings.js";
import type { AppSettings } from "../../settings/app-settings.js";
import { handleProviderAction } from "./provider-processor.js";
import { handleSettingsAction } from "./settings-processor.js";
import { handleWorkspaceInspectorAction } from "./workspace-inspector-processor.js";
import { handleSessionAction } from "./session-processor.js";
import { localizeActionResult } from "../localized-state.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { TurnFidelityPlane, WIRE_VIEWPORT_BYTE_BUDGET } from "../turn-fidelity-plane.js";

describe("IPC processors", () => {
  describe("createSession in a chat project", () => {
    const run = (deps: Record<string, unknown>, params: Record<string, unknown>) =>
      handleSessionAction(
        {
          deps: deps as unknown as IpcServerDeps,
          broadcastSessionListUpdated: vi.fn()
        },
        "createSession",
        params
      );

    it("creates the chat in the project's root, resolved server-side", async () => {
      const createSession = vi.fn(() => ({ sessionId: "s9" }));
      await run(
        {
          createSession,
          resolveChatProjectRootById: (id: string) => (id === "p1" ? "/proj/p1" : null)
        },
        { chatProjectId: "p1" }
      );
      expect(createSession).toHaveBeenCalledWith({ workspaceRoot: "/proj/p1" });
    });

    it("refuses an unknown project, a path next to an id, and an incognito project chat", async () => {
      const createSession = vi.fn(() => ({ sessionId: "s9" }));
      const deps = { createSession, resolveChatProjectRootById: () => null };
      await expect(run(deps, { chatProjectId: "nope" })).rejects.toMatchObject({ status: 404 });
      await expect(run(deps, { chatProjectId: "p1", workspaceRoot: "/x" })).rejects.toMatchObject({
        status: 400
      });
      await expect(run(deps, { chatProjectId: "p1", incognito: true })).rejects.toMatchObject({
        status: 400
      });
      expect(createSession).not.toHaveBeenCalled();
    });

    it("keeps the local workspaceRoot path unchanged", async () => {
      const createSession = vi.fn(() => ({ sessionId: "s9" }));
      await run({ createSession }, { workspaceRoot: "/mac/repo" });
      expect(createSession).toHaveBeenCalledWith({ workspaceRoot: "/mac/repo" });
    });
  });

  it("pages inactive transcripts for older fetches without loading the full session", async () => {
    const messages = [{ id: "older-s1-10", order: 10, role: "user", text: "older", createdAt: 10 }];
    const loadRestoredSessionMessagePage = vi.fn(() => ({ messages, olderAvailable: true }));
    const loadSession = vi.fn(() => {
      throw new Error("full session load should not run");
    });
    const result = await handleSessionAction(
      {
        deps: {
          store: { getState: () => ({ sessionId: "active", messages: [] }) },
          resolveChatProjectRoots: () => [],
          loadRestoredSessionMessagePage,
          loadSession
        } as unknown as IpcServerDeps,
        broadcastSessionListUpdated: vi.fn()
      },
      "fetchOlderMessages",
      { id: "s1", beforeOrder: 20, limit: 7 }
    );

    expect(loadRestoredSessionMessagePage).toHaveBeenCalledWith("s1", 20, 7);
    expect(loadSession).not.toHaveBeenCalled();
    expect(result).toEqual({
      handled: true,
      result: {
        success: true,
        messages: [{ ...messages[0], actions: ["edit", "fork"] }],
        olderAvailable: true
      }
    });
  });

  it("keeps an older page with big rows inside the wire budget, newest rows first", async () => {
    const body = "Absatz mit Inhalt. ".repeat(10_000);
    const rows = Array.from({ length: 24 }, (_, index) => ({
      id: `big-${index + 1}`,
      order: index + 1,
      role: "assistant",
      text: body,
      createdAt: index + 1
    }));
    const result = (await handleSessionAction(
      {
        deps: {
          store: { getState: () => ({ sessionId: "s1", messages: rows }) },
          turnFidelity: new TurnFidelityPlane()
        } as unknown as IpcServerDeps,
        broadcastSessionListUpdated: vi.fn()
      },
      "fetchOlderMessages",
      { id: "s1", beforeOrder: 25, limit: 24 }
    )) as {
      result: {
        messages: Array<{ order: number }>;
        olderAvailable: boolean;
      };
    };

    const page = result.result;
    expect(Buffer.byteLength(JSON.stringify(page.messages))).toBeLessThanOrEqual(
      WIRE_VIEWPORT_BYTE_BUDGET
    );
    expect(page.messages.length).toBeLessThan(24);
    expect(page.messages.at(-1)!.order).toBe(24);
    expect(page.olderAvailable).toBe(true);
  });

  it("uses a restored tail page for inactive session peeks", async () => {
    const messages = [
      { id: "peek-s1-31", order: 31, role: "assistant", text: "latest", createdAt: 31 }
    ];
    const loadRestoredSessionMessagePage = vi.fn(() => ({ messages, olderAvailable: true }));
    const readSession = vi.fn(() => {
      throw new Error("full session read should not run");
    });
    const result = await handleSessionAction(
      {
        deps: {
          store: { getState: () => ({ sessionId: "active", messages: [] }) },
          loadRestoredSessionMessagePage,
          readSession
        } as unknown as IpcServerDeps,
        broadcastSessionListUpdated: vi.fn()
      },
      "peekSession",
      { id: "s1" }
    );

    expect(loadRestoredSessionMessagePage).toHaveBeenCalledWith(
      "s1",
      Number.POSITIVE_INFINITY,
      120
    );
    expect(readSession).not.toHaveBeenCalled();
    expect(result).toEqual({
      handled: true,
      result: { success: true, messages, olderAvailable: true }
    });
  });

  it("answers a folder plan, or an error that never throws", async () => {
    const plan = { path: "/work/Kunden", files: 3 };
    const getFolderIndexPlan = vi.fn(async (folder: string) => {
      if (folder === "/missing") throw new Error("ENOENT: no such file or directory");
      return plan;
    });
    const context = {
      deps: { getFolderIndexPlan } as unknown as IpcServerDeps,
      broadcastSessionListUpdated: vi.fn()
    };

    expect(
      await handleSessionAction(context, "getFolderIndexPlan", { path: "/work/Kunden" })
    ).toEqual({ handled: true, result: plan });
    expect(await handleSessionAction(context, "getFolderIndexPlan", { path: "/missing" })).toEqual({
      handled: true,
      result: { error: "ENOENT: no such file or directory" }
    });
    expect(await handleSessionAction(context, "getFolderIndexPlan", {})).toEqual({
      handled: true,
      result: { error: "path is required" }
    });
  });

  it("lists sessions in the runtime's filing order and files a chat", async () => {
    const broadcastSessionListUpdated = vi.fn();
    const fileSession = vi.fn<NonNullable<IpcServerDeps["fileSession"]>>(() => true);
    const context = {
      deps: {
        listSessions: () => [
          { id: "archived", updatedAt: 9, messageCount: 1, archivedAt: 5 },
          { id: "recent", updatedAt: 8, messageCount: 1 },
          { id: "pinned", updatedAt: 1, messageCount: 1, pinnedAt: 2 }
        ],
        fileSession
      } as unknown as IpcServerDeps,
      broadcastSessionListUpdated
    };
    const listed = await handleSessionAction(context, "listSessions", undefined);
    expect(
      (listed as { result: { sessions: Array<{ id: string }> } }).result.sessions.map((s) => s.id)
    ).toEqual(["pinned", "recent", "archived"]);

    await expect(
      handleSessionAction(context, "setSessionArchived", { id: "recent", archived: true })
    ).resolves.toEqual({ handled: true, result: { success: true } });
    await handleSessionAction(context, "setSessionPinned", { id: "recent", pinned: false });
    expect(fileSession.mock.calls).toEqual([
      ["recent", { archived: true }],
      ["recent", { pinned: false }]
    ]);
    expect(broadcastSessionListUpdated).toHaveBeenCalledTimes(2);
  });

  it("passes the tree listing params through and moves a chat, publishing only a move that happened", async () => {
    const broadcastSessionListUpdated = vi.fn();
    const listSessions = vi.fn<NonNullable<IpcServerDeps["listSessions"]>>(() => []);
    const results = [
      {
        success: true as const,
        sessionId: "s1",
        projectId: "p2",
        projectRoot: "/p2",
        movedFiles: true,
        droppedFolders: []
      },
      { success: false as const, code: "same_project" as const, error: "already there" }
    ];
    const moveSessionToProject = vi.fn<NonNullable<IpcServerDeps["moveSessionToProject"]>>(() =>
      results.shift()!
    );
    const context = {
      deps: { listSessions, moveSessionToProject } as unknown as IpcServerDeps,
      broadcastSessionListUpdated
    };
    await handleSessionAction(context, "listSessions", { scope: "all", includeDesigns: true });
    await handleSessionAction(context, "listSessions", undefined);
    expect(listSessions.mock.calls).toEqual([
      [{ scope: "all", includeDesigns: true }],
      [undefined]
    ]);

    const moved = await handleSessionAction(context, "moveSessionToProject", {
      sessionId: "s1",
      projectId: "p2",
      copyMemories: true
    });
    expect(moved).toMatchObject({ handled: true, result: { success: true, projectId: "p2" } });
    expect(moveSessionToProject).toHaveBeenCalledWith({
      sessionId: "s1",
      projectId: "p2",
      copyMemories: true
    });
    expect(broadcastSessionListUpdated).toHaveBeenCalledTimes(1);
    await handleSessionAction(context, "moveSessionToProject", {
      sessionId: "s1",
      projectId: "p2"
    });
    expect(broadcastSessionListUpdated).toHaveBeenCalledTimes(1);
  });

  it("deletes a project and broadcasts the session list once", async () => {
    const broadcastSessionListUpdated = vi.fn();
    const deleteProject = vi.fn<NonNullable<IpcServerDeps["deleteProject"]>>(async () => ({
      deletedSessionIds: ["session-1"]
    }));
    const context = {
      deps: { deleteProject } as unknown as IpcServerDeps,
      broadcastSessionListUpdated
    };
    await expect(
      handleSessionAction(context, "deleteProject", {
        workspaceRoot: "/tmp/project",
        projectId: "project-1"
      })
    ).resolves.toEqual({
      handled: true,
      result: { success: true, deletedSessionIds: ["session-1"] }
    });
    expect(deleteProject).toHaveBeenCalledWith({
      workspaceRoot: "/tmp/project",
      projectId: "project-1"
    });
    deleteProject.mockRejectedValueOnce(new Error("cleanup failed"));
    await expect(
      handleSessionAction(context, "deleteProject", { workspaceRoot: "/tmp/project" })
    ).rejects.toThrow("cleanup failed");
    expect(broadcastSessionListUpdated).toHaveBeenCalledTimes(1);
  });

  it("forwards linked memory and default tools through the project update contract", async () => {
    const updateChatProject = vi.fn(() => null);
    const broadcastSessionListUpdated = vi.fn();
    await handleSessionAction(
      {
        deps: { updateChatProject } as unknown as IpcServerDeps,
        broadcastSessionListUpdated
      },
      "updateChatProject",
      {
        id: "alpha",
        memoryLinks: ["beta"],
        defaultChatToolGroups: ["web", "files"]
      }
    );
    // Legacy clients may still send defaultChatToolGroups — it is dropped.
    expect(updateChatProject).toHaveBeenCalledWith({
      id: "alpha",
      memoryLinks: ["beta"]
    });
    expect(broadcastSessionListUpdated).toHaveBeenCalledOnce();
  });

  it("forwards a chat project's design system choice and its clearing", async () => {
    const updateChatProject = vi.fn(() => null);
    const context = {
      deps: { updateChatProject } as unknown as IpcServerDeps,
      broadcastSessionListUpdated: vi.fn()
    };
    await handleSessionAction(context, "updateChatProject", {
      id: "alpha",
      designSystem: "minimal"
    });
    await handleSessionAction(context, "updateChatProject", { id: "alpha", designSystem: null });
    await handleSessionAction(context, "updateChatProject", { id: "alpha", designSystem: 7 });
    expect(updateChatProject).toHaveBeenNthCalledWith(1, { id: "alpha", designSystem: "minimal" });
    expect(updateChatProject).toHaveBeenNthCalledWith(2, { id: "alpha", designSystem: null });
    // Anything but a string or null is not a choice.
    expect(updateChatProject).toHaveBeenNthCalledWith(3, { id: "alpha" });
  });

  it("serves another chat project through the host and re-broadcasts on success", async () => {
    const openChatProject = vi.fn(async (input: { projectId: string; sessionId?: string }) =>
      input.projectId === "b"
        ? { success: true, sessionId: "s-b", projectRoot: "/projects/b" }
        : { success: false, error: "unknown project", code: "project_not_found" as const }
    );
    const broadcastSessionListUpdated = vi.fn();
    const broadcastState = vi.fn();
    const context = {
      deps: { openChatProject } as unknown as IpcServerDeps,
      broadcastSessionListUpdated,
      broadcastState
    };
    expect(
      await handleSessionAction(context, "openChatProject", { projectId: " b ", sessionId: "" })
    ).toEqual({
      handled: true,
      result: { success: true, sessionId: "s-b", projectRoot: "/projects/b" }
    });
    expect(openChatProject).toHaveBeenCalledWith({ projectId: "b" });
    expect(broadcastSessionListUpdated).toHaveBeenCalledOnce();
    expect(broadcastState).toHaveBeenCalledOnce();
    await handleSessionAction(context, "openChatProject", { projectId: "b", sessionId: "s-b2" });
    expect(openChatProject).toHaveBeenLastCalledWith({ projectId: "b", sessionId: "s-b2" });
    expect(broadcastSessionListUpdated).toHaveBeenCalledTimes(2);
    expect(broadcastState).toHaveBeenCalledTimes(2);
    expect(
      await handleSessionAction(context, "openChatProject", { projectId: "gone" })
    ).toMatchObject({ handled: true, result: { success: false, code: "project_not_found" } });
    expect(broadcastSessionListUpdated).toHaveBeenCalledTimes(2);
    expect(await handleSessionAction(context, "openChatProject", {})).toMatchObject({
      result: { success: false, code: "invalid_params" }
    });
  });

  it("creates a design-system setup project host-side with typed params", async () => {
    const createDesignSystemSetupProject = vi.fn(async () => ({
      success: true,
      project: { id: "acme" },
      warnings: []
    }));
    const broadcastSessionListUpdated = vi.fn();
    const result = await handleSessionAction(
      {
        deps: { createDesignSystemSetupProject } as unknown as IpcServerDeps,
        broadcastSessionListUpdated
      },
      "createDesignSystemSetupProject",
      {
        name: "Acme",
        blurb: " ",
        notes: "dark first",
        githubUrls: ["u", 3],
        urls: ["https://acme.example/", 7],
        folders: "x"
      }
    );
    expect(createDesignSystemSetupProject).toHaveBeenCalledWith({
      name: "Acme",
      notes: "dark first",
      githubUrls: ["u"],
      urls: ["https://acme.example/"],
      folders: [],
      figFiles: [],
      officeFiles: [],
      assetFiles: []
    });
    expect(result).toMatchObject({ result: { success: true, project: { id: "acme" } } });
    expect(broadcastSessionListUpdated).toHaveBeenCalledOnce();
  });

  it("stamps a project as viewed and tells clients to re-read the listing", async () => {
    const markChatProjectViewed = vi.fn((id: string) =>
      id === "alpha" ? { id, lastViewedAt: 5 } : null
    );
    const broadcastSessionListUpdated = vi.fn();
    const context = {
      deps: { markChatProjectViewed } as unknown as IpcServerDeps,
      broadcastSessionListUpdated
    };
    const ok = await handleSessionAction(context, "markChatProjectViewed", { projectId: "alpha" });
    expect(ok).toEqual({
      handled: true,
      result: { success: true, project: { id: "alpha", lastViewedAt: 5 } }
    });
    expect(broadcastSessionListUpdated).toHaveBeenCalledOnce();
    const unknown = await handleSessionAction(context, "markChatProjectViewed", {
      projectId: "gone"
    });
    expect(unknown).toEqual({
      handled: true,
      result: { success: false, error: "unknown project" }
    });
    const missing = await handleSessionAction(context, "markChatProjectViewed", {});
    expect(missing).toMatchObject({ result: { success: false } });
    expect(broadcastSessionListUpdated).toHaveBeenCalledOnce();
  });

  it("hands the dragged project order to the host and tells clients to re-read the listing", async () => {
    const reorderChatProjects = vi.fn((ids: string[]) => [...ids].reverse());
    const broadcastSessionListUpdated = vi.fn();
    const context = {
      deps: { reorderChatProjects } as unknown as IpcServerDeps,
      broadcastSessionListUpdated
    };
    const ok = await handleSessionAction(context, "reorderChatProjects", { ids: ["a", 7, "b"] });
    expect(reorderChatProjects).toHaveBeenCalledWith(["a", "b"]);
    expect(ok).toEqual({ handled: true, result: { success: true, order: ["b", "a"] } });
    expect(broadcastSessionListUpdated).toHaveBeenCalledOnce();
    const missing = await handleSessionAction(context, "reorderChatProjects", {});
    expect(missing).toMatchObject({ result: { success: false } });
    expect(broadcastSessionListUpdated).toHaveBeenCalledOnce();
  });

  it("lists design folders beside the projects and routes folder edits", async () => {
    const createDesignFolder = vi.fn(() => ({ success: true, folder: { id: "brand-1a2b3c" } }));
    const updateDesignFolder = vi.fn(() => ({ success: true }));
    const deleteDesignFolder = vi.fn(() => ({ success: true }));
    const moveDesignToFolder = vi.fn(() => ({ success: true }));
    const attachDesignFolderReadOnlyPath = vi.fn(() => ({ success: true, path: "/ref" }));
    const broadcastSessionListUpdated = vi.fn();
    const context = {
      deps: {
        listProjects: () => [{ id: "landing" }],
        listDesignFolders: () => [{ id: "brand-1a2b3c" }],
        createDesignFolder,
        updateDesignFolder,
        deleteDesignFolder,
        moveDesignToFolder,
        attachDesignFolderReadOnlyPath
      } as unknown as IpcServerDeps,
      broadcastSessionListUpdated
    };
    expect(await handleSessionAction(context, "listProjects", {})).toEqual({
      handled: true,
      result: { projects: [{ id: "landing" }], designFolders: [{ id: "brand-1a2b3c" }] }
    });

    await handleSessionAction(context, "createDesignFolder", {
      name: "Brand",
      icon: "palette",
      designSystem: "minimal",
      ignored: 1
    });
    expect(createDesignFolder).toHaveBeenCalledWith({
      name: "Brand",
      icon: "palette",
      designSystem: "minimal"
    });
    await handleSessionAction(context, "updateDesignFolder", {
      id: "brand-1a2b3c",
      designSystem: null,
      pinned: true
    });
    expect(updateDesignFolder).toHaveBeenCalledWith({
      id: "brand-1a2b3c",
      designSystem: null,
      pinned: true
    });
    await handleSessionAction(context, "deleteDesignFolder", { id: "brand-1a2b3c" });
    expect(deleteDesignFolder).toHaveBeenCalledWith({ id: "brand-1a2b3c" });
    await handleSessionAction(context, "moveDesignToFolder", { id: "landing", folderId: null });
    expect(moveDesignToFolder).toHaveBeenCalledWith({ id: "landing", folderId: null });
    await handleSessionAction(context, "attachDesignFolderReadOnlyPath", {
      id: "brand-1a2b3c",
      path: "/ref",
      label: "Guides"
    });
    expect(attachDesignFolderReadOnlyPath).toHaveBeenCalledWith({
      id: "brand-1a2b3c",
      path: "/ref",
      label: "Guides"
    });
    expect(broadcastSessionListUpdated).toHaveBeenCalledTimes(5);

    expect(
      await handleSessionAction(context, "moveDesignToFolder", { id: "landing" })
    ).toMatchObject({ result: { success: false } });
    expect(await handleSessionAction(context, "deleteDesignFolder", {})).toMatchObject({
      result: { success: false }
    });
    expect(moveDesignToFolder).toHaveBeenCalledOnce();
    expect(broadcastSessionListUpdated).toHaveBeenCalledTimes(5);
  });

  it("hands a design to a chat project and opens a chat page in Design", async () => {
    const handOffDesignToChatProject = vi.fn(() => ({
      success: true,
      path: "library/Brand",
      absolutePath: "/p/library/Brand"
    }));
    const openInDesign = vi.fn(() => ({ success: true, project: { id: "landing-1" } }));
    const notifyWorkspaceFilesChanged = vi.fn();
    const broadcastSessionListUpdated = vi.fn();
    const context = {
      deps: {
        handOffDesignToChatProject,
        openInDesign,
        notifyWorkspaceFilesChanged,
        resolveChatProjectRoots: (id: string) => (id === "sess-a" ? ["/root"] : [])
      } as unknown as IpcServerDeps,
      broadcastSessionListUpdated
    };

    expect(
      await handleSessionAction(context, "handOffDesignToChatProject", {
        id: "landing",
        targetProjectId: "notes"
      })
    ).toMatchObject({ result: { success: true, path: "library/Brand" } });
    expect(handOffDesignToChatProject).toHaveBeenCalledWith({
      id: "landing",
      targetProjectId: "notes"
    });
    expect(notifyWorkspaceFilesChanged).toHaveBeenCalledWith(["/p/library/Brand"]);
    expect(
      await handleSessionAction(context, "handOffDesignToChatProject", { id: "landing" })
    ).toMatchObject({ result: { success: false, code: "invalid_params" } });

    expect(
      await handleSessionAction(context, "openInDesign", {
        sessionId: "sess-a",
        ref: "artifacts/a/index.html",
        folderId: "brand-1a2b3c",
        ignored: 1
      })
    ).toMatchObject({ result: { success: true, project: { id: "landing-1" } } });
    expect(openInDesign).toHaveBeenCalledWith({
      sessionId: "sess-a",
      projectRoots: ["/root"],
      ref: "artifacts/a/index.html",
      folderId: "brand-1a2b3c"
    });
    // A chat this runtime cannot place has no page to open.
    expect(
      await handleSessionAction(context, "openInDesign", {
        sessionId: "sess-z",
        ref: "artifacts/a.html"
      })
    ).toMatchObject({ result: { success: false, code: "invalid_params" } });
    expect(openInDesign).toHaveBeenCalledOnce();
    expect(broadcastSessionListUpdated).toHaveBeenCalledTimes(2);
  });

  it("passes the folder and duplicate choice on and does not announce a design it did not make", async () => {
    const answer = { success: true, existingDesignId: "repo-1", project: { id: "repo-1" } };
    const openRepoInDesign = vi.fn(() => answer);
    const openInDesign = vi.fn(() => answer);
    const broadcastSessionListUpdated = vi.fn();
    const context = {
      deps: {
        openRepoInDesign,
        openInDesign,
        workspaceRoot: "/work/repo",
        resolveChatProjectRoots: () => ["/root"]
      } as unknown as IpcServerDeps,
      broadcastSessionListUpdated
    };

    expect(
      await handleSessionAction(context, "openRepoInDesign", {
        seedPage: "a.html",
        folderId: "brand-1a2b3c",
        duplicate: true
      })
    ).toMatchObject({ result: { existingDesignId: "repo-1" } });
    expect(openRepoInDesign).toHaveBeenCalledWith({
      workspaceRoot: "/work/repo",
      seedPage: "a.html",
      folderId: "brand-1a2b3c",
      duplicate: true
    });
    await handleSessionAction(context, "openInDesign", {
      sessionId: "sess-a",
      ref: "artifacts/a/index.html",
      duplicate: "yes"
    });
    expect(openInDesign).toHaveBeenCalledWith({
      sessionId: "sess-a",
      projectRoots: ["/root"],
      ref: "artifacts/a/index.html"
    });
    expect(broadcastSessionListUpdated).not.toHaveBeenCalled();
  });

  it("opens the runtime's own workspace in Design, never a path the client names", async () => {
    const openRepoInDesign = vi.fn(() => ({ success: true, project: { id: "repo-1" } }));
    const broadcastSessionListUpdated = vi.fn();
    const context = {
      deps: { openRepoInDesign, workspaceRoot: "/work/repo" } as unknown as IpcServerDeps,
      broadcastSessionListUpdated
    };

    expect(
      await handleSessionAction(context, "openRepoInDesign", {
        seedPage: " .mokun/mockups/a/index.html ",
        outputType: "deck",
        name: " ",
        workspaceRoot: "/etc"
      })
    ).toMatchObject({ result: { success: true, project: { id: "repo-1" } } });
    expect(openRepoInDesign).toHaveBeenCalledWith({
      workspaceRoot: "/work/repo",
      seedPage: ".mokun/mockups/a/index.html",
      outputType: "deck"
    });
    await handleSessionAction(context, "openRepoInDesign", undefined);
    expect(openRepoInDesign).toHaveBeenLastCalledWith({ workspaceRoot: "/work/repo" });
    expect(broadcastSessionListUpdated).toHaveBeenCalledTimes(2);

    // A refusal is typed and changes nothing a client lists.
    openRepoInDesign.mockReturnValueOnce({
      success: false,
      error: "Choose a code folder.",
      code: "code_folder_reserved"
    } as never);
    expect(await handleSessionAction(context, "openRepoInDesign", {})).toMatchObject({
      result: { success: false, code: "code_folder_reserved" }
    });
    expect(broadcastSessionListUpdated).toHaveBeenCalledTimes(2);
    const bare = { deps: {} as IpcServerDeps, broadcastSessionListUpdated };
    expect(await handleSessionAction(bare, "openRepoInDesign", {})).toMatchObject({
      result: { success: false, code: "unavailable" }
    });
  });

  it("reports DocSync's detected stack and fetched docs", async () => {
    const detect = vi.fn(async () => {});
    const sync = vi.fn(async () => {});
    const deps = {
      docsyncController: {
        state: {
          state: "ready",
          enabled: true,
          detectedStack: [{ tech: "react", version: "19" }],
          syncResult: [{ tech: "react", version: "19", pages: 42 }],
          errorMessage: null
        },
        detect,
        sync
      }
    } as unknown as IpcServerDeps;
    const context = { deps, resolveMemoryWorkspaceHash: (value?: string) => value ?? "" };

    const status = await handleMemoryAction(context, "getDocSyncStatus", undefined);
    expect(status).toEqual({
      handled: true,
      result: {
        enabled: true,
        state: "ready",
        detected: [{ tech: "react", version: "19" }],
        synced: [{ tech: "react", version: "19", pages: 42 }],
        errorMessage: null
      }
    });

    const started = await handleMemoryAction(context, "syncDocSync", undefined);
    expect(started).toEqual({ handled: true, result: { success: true } });
    await vi.waitFor(() => expect(sync).toHaveBeenCalled());
    expect(detect).toHaveBeenCalled();
  });

  it("reads the live index and breaks it down by the folders kept fresh", async () => {
    const sources = [{ path: "/work/Kunden", kind: "read-only" as const }];
    const breakdown = {
      sources: [
        {
          path: "/work/Kunden",
          label: "Kunden",
          kind: "read-only",
          fileCount: 2,
          chunkCount: 7,
          lastIndexedAt: 5,
          errorCount: 0,
          errors: []
        }
      ],
      other: null
    };
    const sourceStatus = vi.fn(() => breakdown);
    let index:
      | {
          status: () => unknown;
          sourceStatus: typeof sourceStatus;
          storage: () => unknown;
          isEmbeddingsEnabled: () => boolean;
          isPaused: () => boolean;
        }
      | undefined = {
      status: () => ({ fileCount: 2, chunkCount: 7, lastIndexedAt: 5, lastError: null }),
      sourceStatus,
      storage: () => ({ storageBytes: 4096, embeddedChunkCount: 5 }),
      isEmbeddingsEnabled: () => true,
      isPaused: () => true
    };
    const deps = {
      getSettings: () => defaultSettings,
      getProjectKnowledgeIndex: () => index,
      getProjectKnowledgeSources: () => sources
    } as unknown as IpcServerDeps;
    const context = { deps, resolveMemoryWorkspaceHash: (value?: string) => value ?? "" };

    const status = await handleMemoryAction(context, "getProjectKnowledgeStatus", undefined);
    expect(sourceStatus).toHaveBeenCalledWith(sources);
    expect(status).toEqual({
      handled: true,
      result: {
        available: true,
        enabled: true,
        fileCount: 2,
        chunkCount: 7,
        lastIndexedAt: 5,
        lastError: null,
        storageBytes: 4096,
        embeddedChunkCount: 5,
        embeddingsEnabled: true,
        paused: true,
        ...breakdown
      }
    });

    // The switch closes the index: the next read sees that, not a stale handle.
    index = undefined;
    const closed = await handleMemoryAction(context, "getProjectKnowledgeStatus", undefined);
    const switches = vi.fn((root?: string) => root !== "/projects/off");
    const scoped = { ...context, deps: { ...deps, getProjectKnowledgeEnabled: switches } };
    expect(
      await handleMemoryAction(scoped, "getProjectKnowledgeStatus", {
        workspaceRoot: "/projects/off"
      })
    ).toMatchObject({ result: { enabled: false } });
    expect(await handleMemoryAction(scoped, "getProjectKnowledgeStatus", undefined)).toMatchObject({
      result: { enabled: true }
    });
    expect(switches).toHaveBeenNthCalledWith(1, "/projects/off");
    expect(switches).toHaveBeenNthCalledWith(2, undefined);
    expect(closed).toMatchObject({
      handled: true,
      result: { available: false, sources: [], other: null, storageBytes: 0, paused: false }
    });
  });

  it("clears the document index through the deps and refreshes the wire state", async () => {
    const clear = vi.fn(async (input: { rebuild: boolean }) => ({
      success: true,
      storageBytes: 0,
      paused: !input.rebuild
    }));
    const broadcastState = vi.fn();
    const context = {
      deps: { clearProjectKnowledgeIndex: clear } as unknown as IpcServerDeps,
      resolveMemoryWorkspaceHash: (value?: string) => value ?? "",
      broadcastState
    };
    const kept = await handleMemoryAction(context, "clearProjectKnowledgeIndex", {
      rebuild: false
    });
    expect(kept).toEqual({
      handled: true,
      result: { success: true, storageBytes: 0, paused: true }
    });
    expect(clear).toHaveBeenCalledWith({ rebuild: false });
    expect(broadcastState).toHaveBeenCalledTimes(1);
    await expect(
      handleMemoryAction(
        { deps: {} as IpcServerDeps, resolveMemoryWorkspaceHash: () => "" },
        "clearProjectKnowledgeIndex",
        { rebuild: true }
      )
    ).rejects.toThrow(/not available/);
  });

  it("lists the connector catalog without GUI deps", async () => {
    const result = await handleMcpAction({ deps: {} as any }, "listMcpConnectorCatalog", undefined);
    expect(result.handled).toBe(true);
    if (!result.handled) return;
    const payload = result.result as {
      connectors: Array<{ id: string; json: string; iconSvg: string }>;
    };
    expect(payload.connectors.length).toBeGreaterThan(10);
    expect(payload.connectors.some((entry) => entry.id === "gitlab")).toBe(true);
    expect(payload.connectors.every((entry) => entry.json.includes("mcpServers"))).toBe(true);
    // A brand without an official mark ships "" and the tile uses its SF Symbol.
    expect(
      payload.connectors.every((entry) => entry.iconSvg === "" || entry.iconSvg.startsWith("<svg"))
    ).toBe(true);
    expect(payload.connectors.find((entry) => entry.id === "gitlab")?.iconSvg).toMatch(/^<svg/);
  });

  it("addMcpServerGlobal waits for attach unless Connect opts out", async () => {
    const addMcpServerGlobal = vi.fn();
    await handleMcpAction({ deps: { addMcpServerGlobal } as any }, "addMcpServerGlobal", {
      json: "{}"
    });
    expect(addMcpServerGlobal).toHaveBeenCalledWith("{}", true);

    addMcpServerGlobal.mockClear();
    await handleMcpAction({ deps: { addMcpServerGlobal } as any }, "addMcpServerGlobal", {
      json: "{}",
      waitForAttach: false
    });
    expect(addMcpServerGlobal).toHaveBeenCalledWith("{}", false);
  });

  it("routes task MCP server selection through the agent controller", async () => {
    const setTaskEnabledMcpServers = vi.fn();
    const getToolDiagnostics = vi.fn(() => ({ mcp: ["github"] }));

    const result = await handleMcpAction(
      {
        deps: {
          agentController: { setTaskEnabledMcpServers, getToolDiagnostics }
        } as any
      },
      "setTaskMcpServers",
      { servers: ["github", 42] }
    );

    expect(setTaskEnabledMcpServers).toHaveBeenCalledWith(["github", "42"]);
    expect(result).toEqual({
      handled: true,
      result: { success: true, toolDiagnostics: { mcp: ["github"] } }
    });
  });

  it("routes reconnectMcpServer through the shared bridge owner", async () => {
    const reconnectMcpServer = vi.fn(async () => ({ success: true }));
    const result = await handleMcpAction(
      { deps: { reconnectMcpServer } as any },
      "reconnectMcpServer",
      {
        name: "github"
      }
    );
    expect(reconnectMcpServer).toHaveBeenCalledWith("github", undefined);
    expect(result).toEqual({ handled: true, result: { success: true } });
  });

  it("hands the named chat project and the attach wait to the MCP config calls", async () => {
    const addMcpServer = vi.fn(async () => undefined);
    const toggleMcpServer = vi.fn(async () => undefined);
    const deps = { addMcpServer, toggleMcpServer } as any;
    await handleMcpAction({ deps }, "addMcpServer", {
      json: "{}",
      waitForAttach: false,
      workspaceRoot: "/projects/a"
    });
    await handleMcpAction({ deps }, "toggleMcpServer", { name: "docs", enabled: true });
    expect(addMcpServer).toHaveBeenCalledWith("{}", false, "/projects/a", undefined);
    expect(toggleMcpServer).toHaveBeenCalledWith("docs", true, undefined, undefined);
    await handleMcpAction({ deps }, "toggleMcpServer", {
      name: "docs",
      enabled: false,
      scope: "project",
      workspaceRoot: "/projects/a"
    });
    expect(toggleMcpServer).toHaveBeenCalledWith("docs", false, "project", "/projects/a");
  });

  it("installs a previewed bundle and adds its server through the add-server path", async () => {
    const installMcpBundle = vi.fn(() => ({
      name: "tide-tables",
      installDir: "/config/mcp-bundles/tide-tables",
      serverJson: '{"mcpServers":{"tide-tables":{"command":"node"}}}'
    }));
    const addMcpServer = vi.fn(async () => undefined);
    const result = await handleMcpAction(
      { deps: { installMcpBundle, addMcpServer } as any },
      "installMcpBundle",
      { archivePath: "/downloads/tide.mcpb", expectedDigest: "abc", scope: "global" }
    );
    expect(installMcpBundle).toHaveBeenCalledWith({
      archivePath: "/downloads/tide.mcpb",
      expectedDigest: "abc",
      userConfig: {}
    });
    expect(addMcpServer).toHaveBeenCalledWith(
      '{"mcpServers":{"tide-tables":{"command":"node"}}}',
      true,
      undefined,
      "global"
    );
    expect(result).toEqual({ handled: true, result: { success: true, name: "tide-tables" } });
  });

  it("routes probeMcpServer json through the add-server parser and probes the target", async () => {
    // Port 1 refuses at once: the probe reports unreachable without network.
    const resolveMcpProbeTarget = vi.fn(() => ({ url: "http://127.0.0.1:1/mcp" }));
    const result = await handleMcpAction(
      { deps: { resolveMcpProbeTarget } as any },
      "probeMcpServer",
      { json: '{"url":"http://127.0.0.1:1/mcp"}' }
    );
    expect(resolveMcpProbeTarget).toHaveBeenCalledWith('{"url":"http://127.0.0.1:1/mcp"}');
    expect(result).toMatchObject({
      handled: true,
      result: { status: "unreachable", summary: { tone: "error" } }
    });
    await expect(handleMcpAction({ deps: {} as any }, "probeMcpServer", {})).rejects.toThrow(
      /needs a url/
    );
  });

  it("discoverLocalServers lists the always rows from the settings it is given", async () => {
    const result = await handleProviderAction(
      { deps: { getSettings: () => ({ lmStudioBaseUrl: "http://10.0.0.5:1234/v1" }) } as any },
      "discoverLocalServers"
    );
    expect(result.handled).toBe(true);
    const servers = (result as { result: { servers: Array<{ kind: string }> } }).result.servers;
    expect(
      servers.filter((server) => server.kind === "lmstudio" || server.kind === "ollama")
    ).toHaveLength(2);
  });

  it("revalidateProviderCatalogs starts the host's refreshes and answers at once", async () => {
    const revalidateProviderCatalogs = vi.fn();
    const deps: Pick<IpcServerDeps, "revalidateProviderCatalogs"> = { revalidateProviderCatalogs };
    const result = await handleProviderAction(
      { deps: deps as IpcServerDeps },
      "revalidateProviderCatalogs"
    );
    expect(revalidateProviderCatalogs).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ handled: true, result: { ok: true } });
  });

  it("answers a failed listing with no models, a kind and a sentence", async () => {
    const result = await handleProviderAction(
      {
        deps: {
          discoverProviderModels: vi.fn(async () => Promise.reject(new Error("offline"))),
          getAvailableModels: () => ["local-model"]
        } as any
      },
      "getModels"
    );

    expect(result).toEqual({
      handled: true,
      result: {
        models: [],
        error: expect.not.stringContaining("offline"),
        errorKind: "provider_unreachable",
        displayPhrases: { error: expect.any(Object) }
      }
    });
  });

  it("lists the settings provider's models when no provider is named", async () => {
    const discoverProviderModels = vi.fn(async () => [{ id: "live-model" }]);
    const result = await handleProviderAction(
      { deps: { discoverProviderModels, getAvailableModels: () => [] } as any },
      "getModels"
    );

    expect(discoverProviderModels).toHaveBeenCalledWith("");
    expect(result).toEqual({ handled: true, result: { models: ["live-model"] } });
  });

  it("lists models from the requested provider through the catalog owner", async () => {
    const discoverProviderModels = vi.fn(async () => [{ id: "slot-model" }]);
    const result = await handleProviderAction(
      { deps: { discoverProviderModels, getAvailableModels: () => [] } as any },
      "getModels",
      { provider: "custom:eden" }
    );

    expect(discoverProviderModels).toHaveBeenCalledWith("custom:eden");
    expect(result).toEqual({ handled: true, result: { models: ["slot-model"] } });
  });

  it("tests the requested provider through the catalog owner", async () => {
    const discoverProviderModels = vi.fn(async () => [{ id: "slot-model" }]);
    const result = await handleProviderAction(
      { deps: { discoverProviderModels } as any },
      "testConnection",
      { provider: "custom:eden" }
    );

    expect(discoverProviderModels).toHaveBeenCalledWith("custom:eden");
    expect(result).toEqual({ handled: true, result: { success: true, models: ["slot-model"] } });
  });

  it("tests the settings provider without an id and reports a failed test", async () => {
    const discoverProviderModels = vi
      .fn()
      .mockResolvedValueOnce([{ id: "live" }])
      .mockRejectedValueOnce(new Error("502"));
    const context = { deps: { discoverProviderModels } as any };

    expect(await handleProviderAction(context, "testConnection")).toEqual({
      handled: true,
      result: { success: true, models: ["live"] }
    });
    expect(discoverProviderModels).toHaveBeenCalledWith("");
    expect(await handleProviderAction(context, "testConnection", { provider: "x" })).toEqual({
      handled: true,
      result: expect.objectContaining({ success: false, errorKind: "provider_unreachable" })
    });
    expect(await handleProviderAction({ deps: {} as any }, "testConnection")).toEqual({
      handled: true,
      result: { success: false, error: "Not available" }
    });
  });

  const stored: AppSettings = { ...defaultSettings, provider: "lmstudio", defaultModel: "old" };

  it("setModel stores provider and model together", async () => {
    const setDefaultModel = vi.fn(async () => undefined);
    const updateSettings = vi.fn(async (_next: AppSettings) => undefined);
    const result = await handleSettingsAction(
      {
        deps: {
          selectionStore: { setDefaultModel },
          store: { setState: vi.fn() },
          getSettings: () => ({ ...defaultSettings, provider: "lmstudio", defaultModel: "old" }),
          changeSettings: async (change: (current: AppSettings) => AppSettings) =>
            updateSettings(change(stored))
        } as any,
        broadcastState: vi.fn()
      },
      "setModel",
      { model: "gpt-4.1", provider: "openai" }
    );

    expect(result).toEqual({ handled: true, result: { success: true } });
    expect(setDefaultModel).toHaveBeenCalledWith("gpt-4.1");
    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ provider: "openai", defaultModel: "gpt-4.1" })
    );
  });

  it("setModel makes the pick the focused chat's own (model + provider)", async () => {
    const store = new AgentStore({ activeModel: "old", activeProvider: "lmstudio" });
    const deps = {
      selectionStore: { setDefaultModel: vi.fn(async () => undefined) },
      store,
      getSettings: () => ({ ...defaultSettings, provider: "lmstudio", defaultModel: "old" }),
      changeSettings: vi.fn(async () => undefined)
    } as any;
    await handleSettingsAction({ deps, broadcastState: vi.fn() }, "setModel", {
      model: "claude",
      provider: "anthropic"
    });
    expect(store.getState()).toMatchObject({ activeModel: "claude", activeProvider: "anthropic" });

    // A bare model id comes from the default provider's catalog.
    await handleSettingsAction({ deps, broadcastState: vi.fn() }, "setModel", { model: "qwen" });
    expect(store.getState()).toMatchObject({ activeModel: "qwen", activeProvider: "lmstudio" });
  });

  it("setModel without provider leaves the live provider unchanged", async () => {
    const updateSettings = vi.fn(async (_next: AppSettings) => undefined);
    await handleSettingsAction(
      {
        deps: {
          selectionStore: { setDefaultModel: vi.fn(async () => undefined) },
          store: { setState: vi.fn() },
          getSettings: () => ({ ...defaultSettings, provider: "lmstudio", defaultModel: "old" }),
          changeSettings: async (change: (current: AppSettings) => AppSettings) =>
            updateSettings(change(stored))
        } as any,
        broadcastState: vi.fn()
      },
      "setModel",
      { model: "local-2" }
    );

    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ provider: "lmstudio", defaultModel: "local-2" })
    );
  });

  it("getThinkingVariants uses the live model then settings fallback", async () => {
    const result = await handleSettingsAction(
      {
        deps: {
          store: { getState: () => ({ activeModel: "claude-sonnet-4" }) },
          getSettings: () => ({ ...defaultSettings, provider: "anthropic", defaultModel: "other" })
        } as any,
        broadcastState: vi.fn()
      },
      "getThinkingVariants",
      {}
    );

    expect(result.handled).toBe(true);
    if (!result.handled) return;
    expect(result.result).toEqual(
      expect.objectContaining({
        controllable: true,
        defaultLevelId: "high"
      })
    );
    expect((result.result as { levels: { id: string }[] }).levels.map((l) => l.id)).toEqual([
      "off",
      "high",
      "max"
    ]);
  });

  it("getThinkingVariants honors explicit modelId over the live session", async () => {
    const result = await handleSettingsAction(
      {
        deps: {
          store: { getState: () => ({ activeModel: "claude-sonnet-4" }) },
          getSettings: () => ({ ...defaultSettings, provider: "anthropic" })
        } as any,
        broadcastState: vi.fn()
      },
      "getThinkingVariants",
      { modelId: "openai/gpt-5", provider: "openai" }
    );

    expect(result.handled).toBe(true);
    if (!result.handled) return;
    const ids = (result.result as { levels: { id: string }[] }).levels.map((l) => l.id);
    expect(ids[0]).toBe("none");
    expect(ids).toContain("xhigh");
  });

  it("returns an error when backup zip has no data folder", async () => {
    const missing = await handleBackupAction({ deps: {} as any }, "exportMokunBackup", {
      destinationPath: "/tmp/mokun-backup.zip"
    });
    expect(missing).toEqual({
      handled: true,
      result: { success: false, error: "Data folder not available" }
    });
  });

  it("validates and delegates workspace git inspector actions", async () => {
    const discardWorkspaceGitFile = vi.fn(async () => ({ success: true }));
    const missingPath = await handleWorkspaceInspectorAction(
      { deps: { discardWorkspaceGitFile, workspaceRoot: "/tmp/project" } as any },
      "discardWorkspaceGitFile",
      {}
    );
    const delegated = await handleWorkspaceInspectorAction(
      {
        deps: {
          discardWorkspaceGitFile,
          workspaceRoot: "/tmp/project",
          store: { getState: () => ({ generating: true }) }
        } as any
      },
      "discardWorkspaceGitFile",
      { path: " src/app.ts ", isUntracked: true }
    );

    expect(missingPath).toEqual({
      handled: true,
      result: { success: false, error: "path is required" }
    });
    expect(discardWorkspaceGitFile).toHaveBeenCalledWith("src/app.ts", true, undefined);
    expect(delegated).toEqual({ handled: true, result: { success: true } });
  });

  it("notes a discard that worked on the chat's runs, in the folder the chat works in", async () => {
    const noteDiscarded = vi.fn();
    const noteHistoryFact = vi.fn();
    const state = { generating: false };
    const discardWorkspaceGitFile = vi
      .fn()
      .mockResolvedValueOnce({ success: false, error: "locked" })
      .mockResolvedValue({ success: true });
    const deps = {
      agentController: { warmSideCallLane: () => ({ noteHistoryFact }) },
      store: { getState: () => state },
      checkpointManager: { noteDiscarded },
      discardWorkspaceGitFile,
      getWorkingCopyRoot: () => "/tmp/copy",
      workspaceRoot: "/tmp/project"
    } as any;
    const discard = () =>
      handleWorkspaceInspectorAction({ deps }, "discardWorkspaceGitFile", { path: "src/app.ts" });
    await discard();
    expect(noteDiscarded).not.toHaveBeenCalled();
    await discard();
    expect(noteDiscarded).toHaveBeenCalledWith(path.resolve("/tmp/copy", "src/app.ts"));
    expect(noteHistoryFact).toHaveBeenCalledTimes(1);
    expect(noteHistoryFact.mock.calls[0]?.[0]).toMatch(/The user discarded .* in src\/app\.ts/);
    // A notice would land between the tool calls of a running turn.
    state.generating = true;
    await discard();
    expect(noteHistoryFact).toHaveBeenCalledTimes(1);
  });

  it("forwards the caller's last revision to the git changes load", async () => {
    const loadWorkspaceGitChanges = vi.fn(async () => ({
      success: true,
      unchanged: true,
      revision: "r1"
    }));
    const deps = { loadWorkspaceGitChanges, workspaceRoot: "/tmp/project" } as any;
    await handleWorkspaceInspectorAction({ deps }, "loadWorkspaceGitChanges", undefined);
    await handleWorkspaceInspectorAction({ deps }, "loadWorkspaceGitChanges", {
      ifRevisionNot: "r1"
    });

    expect(loadWorkspaceGitChanges).toHaveBeenNthCalledWith(1, undefined, undefined);
    expect(loadWorkspaceGitChanges).toHaveBeenNthCalledWith(2, "r1", undefined);
  });

  it("ignores a folder param from an older client and loads the workspace", async () => {
    const loadWorkspaceGitChanges = vi.fn(async () => ({ success: true }));
    const deps = { loadWorkspaceGitChanges, workspaceRoot: "/tmp/project" } as any;
    await handleWorkspaceInspectorAction({ deps }, "loadWorkspaceGitChanges", {
      folder: "workingFolder"
    });
    expect(loadWorkspaceGitChanges).toHaveBeenCalledWith(undefined, undefined);
  });

  it("lists and reads workspace files through the inspector processor", async () => {
    const listed = await handleWorkspaceInspectorAction(
      { deps: { workspaceRoot: "/tmp/project" } as any },
      "listWorkspaceFiles",
      { path: "missing-dir" }
    );
    expect(listed).toEqual({
      handled: true,
      result: { success: false, error: "Not a directory: missing-dir" }
    });
    const unreadable = await handleWorkspaceInspectorAction(
      { deps: { workspaceRoot: "/tmp/project" } as any },
      "readWorkspaceFile",
      {}
    );
    expect(unreadable).toEqual({
      handled: true,
      result: { success: false, error: "path is required" }
    });
    const unknown = await handleWorkspaceInspectorAction(
      { deps: { workspaceRoot: "/tmp/project" } as any },
      "nopeWorkspace",
      {}
    );
    expect(unknown).toEqual({ handled: false });
  });

  it("sends only explicitly listed attachment ids, kind-agnostically", async () => {
    const store = createStore({
      sessionId: "session-1",
      // Another client's pending chip must not be swept into this send.
      attachments: [{ id: "phone-image", label: "phone.jpg", originalPath: "/tmp/phone.jpg" }]
    });
    const sendComposer = vi.fn(async () => undefined);
    const attachments = {
      resolve: vi.fn(async () => ({
        images: [{ id: "img-1" }],
        documents: [{ id: "doc-1", filename: "notes.md", text: "hello" }],
        missing: []
      })),
      markSent: vi.fn(),
      releaseRun: vi.fn(async () => undefined),
      describe: vi.fn(() => [])
    };

    const result = await handleGenerationAction(
      {
        deps: {
          store,
          workspaceRoot: "/workspace",
          agentController: { sendComposer },
          attachments
        } as any,
        broadcastState: vi.fn()
      },
      "sendMessage",
      { text: "hi", attachments: ["img-1", "doc-1"] }
    );

    expect(result).toEqual({ handled: true, result: { success: true, queued: false } });
    expect(attachments.resolve).toHaveBeenCalledWith(["img-1", "doc-1"]);
    expect(attachments.markSent).toHaveBeenCalledWith(["img-1", "doc-1"]);
    expect(sendComposer).toHaveBeenCalledWith("hi", {
      imageAttachments: [{ id: "img-1" }],
      documentAttachments: [{ id: "doc-1", filename: "notes.md", text: "hello" }]
    });
    await vi.waitFor(() => expect(attachments.releaseRun).toHaveBeenCalledWith(["img-1", "doc-1"]));
  });

  it("fails the send loudly when an attachment id expired", async () => {
    const store = createStore({ sessionId: "session-1", attachments: [] });
    const sendComposer = vi.fn(async () => undefined);
    const result = await handleGenerationAction(
      {
        deps: {
          store,
          workspaceRoot: "/workspace",
          agentController: { sendComposer },
          attachments: {
            resolve: vi.fn(async () => ({ images: [], documents: [], missing: ["gone"] })),
            markSent: vi.fn(),
            releaseRun: vi.fn(async () => undefined),
            describe: vi.fn(() => [])
          }
        } as any,
        broadcastState: vi.fn()
      },
      "sendMessage",
      { text: "hi", attachments: ["gone"] }
    );
    expect(result).toMatchObject({
      handled: true,
      result: { success: false, code: "attachment_missing", missing: ["gone"] }
    });
    expect(sendComposer).not.toHaveBeenCalled();
  });

  it("queues a follow-up while generation is in progress", async () => {
    const store = createStore({
      generating: true,
      attachments: []
    });
    const enqueueComposerFollowUp = vi.fn();
    const sendComposer = vi.fn(async () => undefined);

    const result = await handleGenerationAction(
      {
        deps: {
          store,
          workspaceRoot: "/workspace",
          agentController: { sendComposer, enqueueComposerFollowUp },
          attachments: { markSent: vi.fn(), describe: vi.fn(() => []) }
        } as any,
        broadcastState: vi.fn()
      },
      "sendMessage",
      { text: "follow up please" }
    );

    expect(result).toEqual({ handled: true, result: { success: true, queued: true } });
    expect(sendComposer).not.toHaveBeenCalled();
    expect(enqueueComposerFollowUp).toHaveBeenCalledWith(
      expect.objectContaining({ text: "follow up please" })
    );
  });

  describe("clearComposerQueue", () => {
    const run = (params: unknown) => {
      const clearComposerQueue = vi.fn();
      const result = handleGenerationAction(
        {
          deps: { store: createStore({}), agentController: { clearComposerQueue } } as any,
          broadcastState: vi.fn()
        },
        "clearComposerQueue",
        params
      );
      return { clearComposerQueue, result };
    };

    it("clears the whole queue only when no id is given", async () => {
      for (const params of [undefined, {}, { id: null }]) {
        const { clearComposerQueue, result } = run(params);
        await expect(result).resolves.toEqual({ handled: true, result: { success: true } });
        expect(clearComposerQueue).toHaveBeenCalledWith(undefined);
      }
    });

    it("removes just the named item", async () => {
      const { clearComposerQueue, result } = run({ id: "q_1" });
      await expect(result).resolves.toEqual({ handled: true, result: { success: true } });
      expect(clearComposerQueue).toHaveBeenCalledWith("q_1");
    });

    it("refuses a malformed id instead of clearing everything", async () => {
      for (const id of ["", "   ", 42, {}]) {
        const { clearComposerQueue, result } = run({ id });
        await expect(result).resolves.toMatchObject({
          handled: true,
          result: { success: false }
        });
        expect(clearComposerQueue).not.toHaveBeenCalled();
      }
    });
  });

  const summary = {
    id: "att-1",
    kind: "image",
    mediaClass: "image",
    mediaType: "image/jpeg",
    label: "Original Photo.jpg",
    originalPath: "/ws/uploads/chat/Original Photo.jpg",
    bytes: 10,
    sourceHash: "h",
    status: "ready"
  };

  it("admits path attachments through the registry with one result shape", async () => {
    const store = createStore({ sessionId: "session-1", attachments: [] });
    const admit = vi.fn(async () => summary);
    const result = await handleAttachmentAction(
      { deps: { store, attachments: { admit } } as any },
      "attach",
      { path: "/tmp/photo.jpg", filename: "Original Photo.jpg" }
    );
    expect(result).toEqual({
      handled: true,
      result: { success: true, id: "att-1", filename: "Original Photo.jpg", attachment: summary }
    });
    expect(admit).toHaveBeenCalledWith({
      sessionId: "session-1",
      path: "/tmp/photo.jpg",
      filename: "Original Photo.jpg",
      origin: "path"
    });
  });

  it("admits inline base64 payloads as origin=inline", async () => {
    const store = createStore({ sessionId: "session-1", attachments: [] });
    const admit = vi.fn(async () => summary);
    await handleAttachmentAction({ deps: { store, attachments: { admit } } as any }, "attach", {
      data: "aGVsbG8=",
      filename: "phone.pdf"
    });
    expect(admit).toHaveBeenCalledWith({
      sessionId: "session-1",
      data: "aGVsbG8=",
      filename: "phone.pdf",
      origin: "inline"
    });
  });

  it("returns structured admission errors instead of throwing", async () => {
    const { AttachmentAdmissionError } = await import("../../attachments/attachment-limits.js");
    const store = createStore({ sessionId: "session-1", attachments: [] });
    const admit = vi.fn(async () => {
      throw new AttachmentAdmissionError("attachment_too_large", "too big");
    });
    const result = await handleAttachmentAction(
      { deps: { store, attachments: { admit } } as any },
      "attach",
      { path: "/tmp/huge.bin" }
    );
    expect(result).toEqual({
      handled: true,
      result: { success: false, code: "attachment_too_large", reason: "too big", error: "too big" }
    });
  });

  it("detaches through the registry", async () => {
    const detach = vi.fn(async () => undefined);
    await handleAttachmentAction({ deps: { attachments: { detach } } as any }, "detach", {
      id: "att-1"
    });
    expect(detach).toHaveBeenCalledWith("att-1");
  });

  it("hands a per-project skill switch to the host with the project it names", async () => {
    const { handleSkillAction } = await import("./skill-processor.js");
    const setSkillEnabled = vi.fn(async () => undefined);
    const result = await handleSkillAction(
      { deps: { setSkillEnabled } as any },
      "setSkillEnabled",
      { id: "checklist", enabled: false, workspaceRoot: "/projects/a", scope: "project" }
    );
    expect(setSkillEnabled).toHaveBeenCalledWith({
      id: "checklist",
      enabled: false,
      workspaceRoot: "/projects/a"
    });
    expect(result).toEqual({ handled: true, result: { success: true } });
  });

  it("hides command hints with profile-denied preferred tools", async () => {
    const { handleSkillAction } = await import("./skill-processor.js");
    const skillService = { getSurfaceMode: () => "chat", discover: () => {} };
    const getWorkspaceSummary = () => "[MOKUN_CHAT_MODE]";

    const mac = await handleSkillAction(
      { deps: { skillService, getWorkspaceSummary } as any },
      "listComposerCommands",
      {}
    );
    const macIds = (
      (mac as { result?: { commands: Array<{ id: string }> } }).result?.commands ?? []
    ).map((command) => command.id);
    expect(macIds).toContain("widget");
    expect(macIds).toContain("tracker");

    // A design project's summary narrows the hints to its output type's tools.
    const design = await handleSkillAction(
      {
        deps: {
          skillService,
          getWorkspaceSummary: () => '[MOKUN_CHAT_MODE]\n[MOKUN_DESIGN_PROJECT output="website"]'
        } as any
      },
      "listComposerCommands",
      {}
    );
    const designIds = (
      (design as { result?: { commands: Array<{ id: string }> } }).result?.commands ?? []
    ).map((command) => command.id);
    expect(designIds).not.toContain("whiteboard");
    expect(designIds).toContain("artifact");
  });

  it("rejects stale permission resolutions", async () => {
    const resolve = vi.fn();
    const store = createStore({
      pendingPermission: { toolCallId: "current", resolve }
    });

    const result = await handleInteractionAction({ deps: { store } as any }, "resolvePermission", {
      allowed: true,
      toolCallId: "old"
    });

    expect(result).toEqual({
      handled: true,
      result: { success: false, reason: "stale permission", error: "stale_ask" }
    });
    expect(resolve).not.toHaveBeenCalled();
  });

  it("answers stale_ask for a named ask that is no longer pending, and nothing for a bare deny", async () => {
    const store = createStore({ pendingPermission: undefined });
    const named = await handleInteractionAction({ deps: { store } as any }, "resolvePermission", {
      allowed: false,
      toolCallId: "gone"
    });
    expect(named).toEqual({
      handled: true,
      result: { success: false, reason: "no pending permission", error: "stale_ask" }
    });
    const bare = await handleInteractionAction({ deps: { store } as any }, "resolvePermission", {
      allowed: false
    });
    expect(bare).toEqual({
      handled: true,
      result: { success: false, reason: "no pending permission" }
    });
  });

  it("never approves a pending ask for an allow that names none", async () => {
    const resolve = vi.fn();
    const store = createStore({
      pendingPermission: { toolCallId: "current", resolve }
    });
    const context = { deps: { store } as any };

    const blind = await handleInteractionAction(context, "resolvePermission", { allowed: true });
    expect(blind).toEqual({
      handled: true,
      result: { success: false, reason: "toolCallId required to allow" }
    });
    expect(resolve).not.toHaveBeenCalled();

    // A deny needs no id: it is the safe side.
    const denied = await handleInteractionAction(context, "resolvePermission", { allowed: false });
    expect(denied).toEqual({ handled: true, result: { success: true } });
    expect(resolve).toHaveBeenCalledWith(expect.objectContaining({ allowed: false }));
  });

  it("advances multi-step pending user input without resolving until the last answer", async () => {
    const resolve = vi.fn();
    const steps = [
      {
        id: "route",
        question: "Which route?",
        options: [{ id: "a", label: "A" }],
        allowFreeform: false
      },
      {
        id: "type",
        question: "Which type?",
        options: [{ id: "k", label: "Knowledge" }],
        allowFreeform: false
      }
    ];
    let state: Record<string, any> = {
      messages: [],
      attachments: [],
      pendingUserInput: {
        id: "q1",
        steps,
        stepIndex: 0,
        collected: [],
        question: steps[0]!.question,
        options: steps[0]!.options,
        allowFreeform: false,
        resolve
      }
    };
    const store = {
      getState: () => state,
      setPendingUserInput: vi.fn((input: unknown) => {
        state = { ...state, pendingUserInput: input };
      }),
      clearPendingUserInput: vi.fn(() => {
        state = { ...state, pendingUserInput: null };
      })
    };

    const first = await handleInteractionAction({ deps: { store } as any }, "resolveUserInput", {
      answer: "A",
      optionId: "a"
    });
    expect(first).toEqual({ handled: true, result: { success: true } });
    expect(resolve).not.toHaveBeenCalled();
    expect(store.clearPendingUserInput).not.toHaveBeenCalled();
    expect(state.pendingUserInput.stepIndex).toBe(1);
    expect(state.pendingUserInput.question).toBe("Which type?");
    expect(state.pendingUserInput.collected).toEqual([
      { stepId: "route", answer: "A", optionId: "a" }
    ]);

    const second = await handleInteractionAction({ deps: { store } as any }, "resolveUserInput", {
      answer: "Knowledge",
      optionId: "k"
    });
    expect(second).toEqual({ handled: true, result: { success: true } });
    expect(resolve).toHaveBeenCalledWith({
      answers: [
        { stepId: "route", answer: "A", optionId: "a" },
        { stepId: "type", answer: "Knowledge", optionId: "k" }
      ]
    });
    expect(store.clearPendingUserInput).toHaveBeenCalledOnce();
  });

  it("refuses an answer that names a step the question has left, as a stale permission is", async () => {
    const resolve = vi.fn();
    const steps = [
      {
        id: "tree",
        question: "Which tree?",
        options: [{ id: "a", label: "Apple" }],
        allowFreeform: false
      },
      {
        id: "month",
        question: "Which month?",
        options: [{ id: "m", label: "May" }],
        allowFreeform: false
      }
    ];
    let state: Record<string, any> = {
      messages: [],
      attachments: [],
      pendingUserInput: {
        id: "q-orchard",
        steps,
        stepIndex: 0,
        collected: [],
        question: steps[0]!.question,
        options: steps[0]!.options,
        allowFreeform: false,
        resolve
      }
    };
    const store = {
      getState: () => state,
      setPendingUserInput: vi.fn((input: unknown) => {
        state = { ...state, pendingUserInput: input };
      }),
      clearPendingUserInput: vi.fn(() => {
        state = { ...state, pendingUserInput: null };
      })
    };
    const answer = (params: object) =>
      handleInteractionAction({ deps: { store } as never }, "resolveUserInput", params);
    const stale = {
      handled: true,
      result: { success: false, reason: "stale user input", error: "stale_ask" }
    };
    const first = { id: "q-orchard", optionId: "a", answer: "Apple", stepIndex: 0 };

    expect(await answer(first)).toEqual({ handled: true, result: { success: true } });
    // The second client's answer to the same step, arriving late.
    expect(await answer(first)).toEqual(stale);
    expect(await answer({ id: "q-orchard", cancelled: true, stepIndex: 0 })).toEqual(stale);
    expect(state.pendingUserInput.stepIndex).toBe(1);
    expect(resolve).not.toHaveBeenCalled();

    const last = { id: "q-orchard", optionId: "m", answer: "May", stepIndex: 1 };
    expect(await answer(last)).toEqual({ handled: true, result: { success: true } });
    expect(await answer(last)).toEqual(stale);
    // Without an id the named step still guards: nothing is pending any more.
    expect(await answer({ answer: "May", stepIndex: 1 })).toEqual(stale);
    expect(resolve).toHaveBeenCalledOnce();
  });
});

describe("getOsSandboxStatus", () => {
  it("reports measured readiness together with the effective mode", async () => {
    const result = await handleSettingsAction(
      {
        deps: { workspaceRoot: process.cwd() } as unknown as IpcServerDeps,
        broadcastState: vi.fn()
      },
      "getOsSandboxStatus",
      { recheck: true }
    );

    expect(result.handled).toBe(true);
    const status = (result as { result: Record<string, unknown> }).result;
    expect(status).toMatchObject({ platform: process.platform });
    expect(["off", "prefer", "require"]).toContain(status.mode);
    expect(status.required).toBe(status.mode === "require");
    expect(typeof status.ready).toBe("boolean");
    expect(typeof status.canSetUp).toBe("boolean");
    if (process.platform === "darwin") {
      expect(status).toMatchObject({ helper: "sandbox-exec", ready: true });
    }
  });
});

describe("fetchTurnDetails (Turn-Fidelity Plane heavy retrieval)", () => {
  const turnPresentation = {
    turnId: "turn_abc",
    steps: [
      {
        id: "s1",
        kind: "tool",
        phase: "completed",
        title: "Ran",
        summary: "npm test",
        icon: "terminal"
      }
    ],
    startedAt: 1000,
    collapseSummary: "Ran npm test"
  };

  function depsWith(store: Record<string, unknown>, loadSession?: () => unknown) {
    return {
      store: { getState: () => store },
      loadSession: (_id: string) => {
        if (!loadSession) throw new Error("loadSession not available");
        return loadSession();
      }
    } as any;
  }

  it("returns the full turn from the active session's store", async () => {
    const store = {
      sessionId: "s1",
      messages: [
        { id: "a1", order: 1, role: "assistant", text: "", createdAt: 1, turnPresentation }
      ]
    };
    const result = await handleSessionAction(
      { deps: depsWith(store), broadcastSessionListUpdated: vi.fn() },
      "fetchTurnDetails",
      { id: "s1", turnId: "turn_abc" }
    );

    expect(result).toEqual({
      handled: true,
      result: {
        success: true,
        turn: { turnId: "turn_abc", assistantMessageId: "a1", turnPresentation }
      }
    });
  });

  it("returns the live rail from the store when the turn is not on a message yet", async () => {
    const live = {
      ...turnPresentation,
      turnId: "turn_live",
      bodiesDeferred: true
    };
    const result = await handleSessionAction(
      {
        deps: depsWith({ sessionId: "s1", messages: [], liveTurnPresentation: live }),
        broadcastSessionListUpdated: vi.fn()
      },
      "fetchTurnDetails",
      { id: "s1", turnId: "turn_live" }
    );

    expect(result).toEqual({
      handled: true,
      result: {
        success: true,
        turn: {
          turnId: "turn_live",
          assistantMessageId: "",
          turnPresentation: { ...turnPresentation, turnId: "turn_live" }
        }
      }
    });
  });

  it("falls back to the persisted session when the store holds a different session", async () => {
    const disk = {
      messages: [
        { role: "assistant", id: "persisted-a1", text: "done", createdAt: 2, turnPresentation }
      ]
    };
    const result = await handleSessionAction(
      {
        deps: depsWith({ sessionId: "other", messages: [] }, () => disk),
        broadcastSessionListUpdated: vi.fn()
      },
      "fetchTurnDetails",
      { id: "s2", turnId: "turn_abc" }
    );

    expect(result).toEqual({
      handled: true,
      result: {
        success: true,
        turn: { turnId: "turn_abc", assistantMessageId: "persisted-a1", turnPresentation }
      }
    });
  });

  it("rejects when id/turnId are missing or the turn cannot be found", async () => {
    const store = { sessionId: "s1", messages: [] };
    await expect(
      handleSessionAction(
        { deps: depsWith(store), broadcastSessionListUpdated: vi.fn() },
        "fetchTurnDetails",
        {}
      )
    ).rejects.toThrow("requires id and turnId");
    await expect(
      handleSessionAction(
        { deps: depsWith(store, () => null), broadcastSessionListUpdated: vi.fn() },
        "fetchTurnDetails",
        { id: "missing", turnId: "turn_x" }
      )
    ).rejects.toThrow("Session not found: missing");
  });
});

describe("fetchMessageDetails (Turn-Fidelity Plane heavy message reasoning)", () => {
  function depsWith(store: Record<string, unknown>, loadSession?: () => unknown) {
    return {
      store: { getState: () => store },
      loadSession: (_id: string) => {
        if (!loadSession) throw new Error("loadSession not available");
        return loadSession();
      }
    } as any;
  }

  it("returns full reasoning from the active store", async () => {
    const reasoning = "r".repeat(4000);
    const store = {
      sessionId: "s1",
      messages: [{ id: "a1", order: 1, role: "assistant", text: "", createdAt: 1, reasoning }]
    };
    const result = await handleSessionAction(
      { deps: depsWith(store), broadcastSessionListUpdated: vi.fn() },
      "fetchMessageDetails",
      { id: "s1", messageId: "a1" }
    );
    expect(result).toEqual({
      handled: true,
      result: { success: true, message: { messageId: "a1", reasoning } }
    });
  });
});

describe("fetchMessageDetails — a deferred chat body", () => {
  it("returns the full text of a user and an assistant row the wire cut", async () => {
    const body = "Ein sehr langer Beitrag. ".repeat(60_000);
    const store = {
      sessionId: "s1",
      messages: [
        { id: "u1", order: 1, role: "user", text: body, createdAt: 1 },
        { id: "a1", order: 2, role: "assistant", text: body, createdAt: 2 }
      ]
    };
    const deps = { store: { getState: () => store } } as unknown as IpcServerDeps;
    for (const messageId of ["u1", "a1"]) {
      const answer = await handleSessionAction(
        { deps, broadcastSessionListUpdated: vi.fn() },
        "fetchMessageDetails",
        { id: "s1", messageId }
      );
      expect(answer).toEqual({
        handled: true,
        result: { success: true, message: { messageId, text: body } }
      });
    }
  });
});

describe("setChatWorkingFolder", () => {
  it("delegates to deps and broadcasts state", async () => {
    const setChatWorkingFolder = vi.fn(() => ({ success: true, path: "/Users/dev/Inbox" }));
    const broadcastState = vi.fn();
    const result = await handleSessionAction(
      {
        deps: { setChatWorkingFolder } as any,
        broadcastSessionListUpdated: vi.fn(),
        broadcastState
      },
      "setChatWorkingFolder",
      { path: "/Users/dev/Inbox" }
    );
    expect(setChatWorkingFolder).toHaveBeenCalledWith("/Users/dev/Inbox");
    expect(broadcastState).toHaveBeenCalledOnce();
    expect(result).toEqual({
      handled: true,
      result: { success: true, path: "/Users/dev/Inbox" }
    });
  });

  it("clears the grant when path is null", async () => {
    const setChatWorkingFolder = vi.fn(() => ({ success: true, path: null }));
    const result = await handleSessionAction(
      {
        deps: { setChatWorkingFolder } as any,
        broadcastSessionListUpdated: vi.fn()
      },
      "setChatWorkingFolder",
      { path: null }
    );
    expect(setChatWorkingFolder).toHaveBeenCalledWith(null);
    expect(result).toEqual({
      handled: true,
      result: { success: true, path: null }
    });
  });
  it("returns a chat left without any folder to the default approval mode", async () => {
    const store = new AgentStore();
    store.setState((prev) => ({ ...prev, approvalMode: "full-auto" }));
    const deps = {
      store,
      setChatWorkingFolder: vi.fn(() => ({ success: true, path: null })),
      getWorkingFolder: vi.fn(() => null)
    };
    await handleSessionAction(
      { deps: deps as any, broadcastSessionListUpdated: vi.fn() },
      "setChatWorkingFolder",
      { path: null }
    );
    expect(store.getState().approvalMode).toBe("accept-edits");
  });

  it("keeps the approval mode while the chat still has a folder (its own or its project's)", async () => {
    const store = new AgentStore();
    store.setState((prev) => ({ ...prev, approvalMode: "ask" }));
    const deps = {
      store,
      setChatWorkingFolder: vi.fn(() => ({ success: true, path: null })),
      getWorkingFolder: vi.fn(() => "/Users/dev/Project")
    };
    await handleSessionAction(
      { deps: deps as any, broadcastSessionListUpdated: vi.fn() },
      "setChatWorkingFolder",
      { path: null }
    );
    expect(store.getState().approvalMode).toBe("ask");
  });
});

describe("patchSessionPins", () => {
  it("delegates to deps and broadcasts state", async () => {
    const patchSessionPins = vi.fn(() => ({
      success: true,
      chatMcpServers: ["github"]
    }));
    const broadcastState = vi.fn();
    const result = await handleSessionAction(
      {
        deps: { patchSessionPins } as any,
        broadcastSessionListUpdated: vi.fn(),
        broadcastState
      },
      "patchSessionPins",
      { chatToolGroups: ["web"], chatMcpServers: ["github"] }
    );
    // Legacy tool-group pins from old clients are ignored.
    expect(patchSessionPins).toHaveBeenCalledWith({ chatMcpServers: ["github"] });
    expect(broadcastState).toHaveBeenCalledOnce();
    expect(result).toEqual({
      handled: true,
      result: {
        success: true,
        chatMcpServers: ["github"]
      }
    });
  });

  it("omits unspecified pin fields so an empty patch does not wipe MCP", async () => {
    const patchSessionPins = vi.fn(() => ({
      success: true,
      chatMcpServers: ["github"]
    }));
    await handleSessionAction(
      {
        deps: { patchSessionPins } as any,
        broadcastSessionListUpdated: vi.fn()
      },
      "patchSessionPins",
      { chatToolGroups: ["code"] }
    );
    expect(patchSessionPins).toHaveBeenCalledWith({});
  });
});

describe("resolvePlanApproval", () => {
  function planDeps() {
    const store = createStore({
      sessionId: "session-1",
      approvalMode: "plan",
      generating: false,
      messages: [
        {
          id: "plan-1",
          order: 1,
          role: "assistant",
          text: "Plan: touch one file.",
          createdAt: 1,
          planApproval: true
        }
      ],
      attachments: []
    });
    const sendComposer = vi.fn(async () => undefined);
    const admitOnce = vi.fn(async (_id: string, run: () => Promise<unknown>) => ({
      result: await run(),
      duplicate: false
    }));
    const deps = {
      store,
      workspaceRoot: "/workspace",
      agentController: {
        sendComposer,
        composerAdmissions: { admitOnce }
      },
      attachments: {
        resolve: vi.fn(async () => ({ images: [], documents: [], missing: [] })),
        markSent: vi.fn(),
        releaseRun: vi.fn(async () => undefined),
        describe: vi.fn(() => [])
      }
    } as any;
    return { store, sendComposer, admitOnce, deps };
  }

  const call = (deps: any, params: unknown): Promise<any> =>
    handleGenerationAction({ deps, broadcastState: vi.fn() }, "resolvePlanApproval", params);

  it("approve leaves plan mode, clears the marker and admits the proceed turn", async () => {
    const { store, sendComposer, admitOnce, deps } = planDeps();
    const result = await call(deps, { messageId: "plan-1", decision: "approve" });
    expect(result).toEqual({ handled: true, result: { success: true, queued: false } });
    expect(store.getState().approvalMode).toBe("accept-edits");
    expect(store.getState().messages.some((m: any) => m.planApproval)).toBe(false);
    expect(sendComposer).toHaveBeenNthCalledWith(1, "Proceed with the plan.", expect.any(Object));
    expect(admitOnce).toHaveBeenCalledWith(
      "plan-approval:plan-1",
      expect.any(Function),
      expect.any(Function)
    );
  });

  it("request_changes stays in plan mode and sends the feedback turn", async () => {
    const { store, sendComposer, deps } = planDeps();
    const result = await call(deps, {
      decision: "request_changes",
      feedback: " Add a rollback step."
    });
    expect(result).toEqual({ handled: true, result: { success: true, queued: false } });
    expect(store.getState().approvalMode).toBe("plan");
    expect(store.getState().messages.some((m: any) => m.planApproval)).toBe(false);
    expect(sendComposer).toHaveBeenNthCalledWith(1, "Add a rollback step.", expect.any(Object));
  });

  it("fails closed on every stale or incomplete answer", async () => {
    const cases: Array<[any, unknown, string]> = [];
    {
      const { deps } = planDeps();
      (deps.store.getState() as any).approvalMode = "accept-edits";
      cases.push([deps, { decision: "approve" }, "This chat is no longer in plan mode."]);
    }
    {
      const { deps } = planDeps();
      (deps.store.getState() as any).generating = true;
      cases.push([deps, { decision: "approve" }, "Wait for the current answer to finish."]);
    }
    {
      const { deps } = planDeps();
      (deps.store.getState() as any).messages = [];
      cases.push([deps, { decision: "approve" }, "There is no plan waiting for approval."]);
    }
    {
      const { deps } = planDeps();
      cases.push([
        deps,
        { messageId: "plan-0", decision: "approve" },
        "A newer plan replaced this one."
      ]);
    }
    {
      const { deps } = planDeps();
      cases.push([deps, { decision: "request_changes" }, "Describe the changes you want first."]);
    }
    {
      const { deps } = planDeps();
      cases.push([deps, { decision: "maybe" }, "Choose Approve or Request changes."]);
    }
    for (const [deps, params, reason] of cases) {
      const result = await call(deps, params);
      expect(result).toMatchObject({ handled: true, result: { success: false, reason } });
    }
  });

  it("names the refusal as a display phrase for the caller's language", async () => {
    const { deps } = planDeps();
    const { result } = (await call(deps, { messageId: "plan-0", decision: "approve" })) as any;
    expect(result.displayPhrases).toEqual({ reason: { key: "plan.refused.stale" } });
    const german = localizeActionResult("resolvePlanApproval", result, "de") as { reason: string };
    expect(german.reason).toBe("Ein neuerer Plan hat diesen ersetzt.");
    expect(german).not.toHaveProperty("displayPhrases");
  });

  it("a refused approve keeps the card answerable and plan mode on", async () => {
    const { store, deps } = planDeps();
    deps.agentController.composerAdmissions.admitOnce = vi.fn(async () => ({
      result: { success: false, reason: "empty message" },
      duplicate: false
    }));
    const result = await call(deps, { messageId: "plan-1", decision: "approve" });
    expect(result).toEqual({ handled: true, result: { success: false, reason: "empty message" } });
    expect(store.getState().approvalMode).toBe("plan");
    expect(store.getState().messages.some((m: any) => m.planApproval)).toBe(true);
  });

  it("a refused feedback send keeps the marker", async () => {
    const { store, deps } = planDeps();
    deps.agentController.composerAdmissions.admitOnce = vi.fn(async () => ({
      result: { success: false, reason: "empty message" },
      duplicate: false
    }));
    const result = await call(deps, { decision: "request_changes", feedback: "More detail" });
    expect((result as any).result.success).toBe(false);
    expect(store.getState().messages.some((m: any) => m.planApproval)).toBe(true);
  });

  it("setApprovalMode keeps a waiting plan card when plan is picked again", async () => {
    const { store, deps } = planDeps();
    await handleGenerationAction({ deps, broadcastState: vi.fn() }, "setApprovalMode", {
      mode: "plan"
    });
    expect(store.getState().messages.some((m: any) => m.planApproval)).toBe(true);
  });

  it("setApprovalMode strips the marker when the mode leaves plan", async () => {
    const { store, deps } = planDeps();
    const result = await handleGenerationAction(
      { deps, broadcastState: vi.fn() },
      "setApprovalMode",
      { mode: "accept-edits" }
    );
    expect(result).toEqual({ handled: true, result: { success: true } });
    expect(store.getState().approvalMode).toBe("accept-edits");
    expect(store.getState().messages.some((m: any) => m.planApproval)).toBe(false);
  });
});

function createStore(initialState: Record<string, any>) {
  let state: Record<string, any> = {
    messages: [],
    attachments: [],
    ...initialState
  };
  return {
    getState: () => state,
    setState: (updater: any) => {
      state = typeof updater === "function" ? updater(state) : updater;
    },
    setPendingUserInput: vi.fn((input: unknown) => {
      state = { ...state, pendingUserInput: input };
    }),
    clearPendingPermission: vi.fn(() => {
      state = { ...state, pendingPermission: null };
    }),
    clearPendingUserInput: vi.fn(() => {
      state = { ...state, pendingUserInput: null };
    }),
    applySystemMessage: vi.fn(),
    applyNotice: vi.fn()
  };
}
