// @vitest-environment jsdom
import { act, render, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { INITIAL_APP_SHELL, type AppShellState } from "../application/app-shell-store.js";
import { useDesignTab } from "./use-design-tab.js";

function fakeStore(results: Record<string, unknown>) {
  const calls: Array<{ method: string; params: unknown }> = [];
  let snapshot = view("/chat");
  const listeners = new Set<() => void>();
  return {
    calls,
    // The preview hooks read the live-turn slices straight from the store.
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    publish: (next: unknown) => {
      snapshot = next as typeof snapshot;
      for (const listener of listeners) listener();
    },
    executeRaw: vi.fn(async (method: string, params?: unknown) => {
      calls.push({ method, params });
      return { kind: "ok" as const, result: results[method] ?? {} };
    })
  };
}

/** Rust's page staging, recorded (`stage_design_preview`). */
function framePort() {
  const staged: Array<[string, string, string]> = [];
  return {
    staged,
    stage: vi.fn(async (connectionId: string, sessionId: string, pageRef: string) => {
      staged.push([connectionId, sessionId, pageRef]);
      return `mokun-design://localhost/${"a".repeat(32)}/${pageRef}`;
    }),
    release: vi.fn(async () => undefined)
  };
}

function view(workspaceRoot: string, revision = 0) {
  return {
    connection: "ready",
    focusedSessionId: "sess-1",
    sessionActivity: {},
    stream: {
      connectionId: "c1",
      workspaceRoot,
      workspaceFilesRevision: revision,
      scalars: {},
      messages: [],
      liveTurn: null
    }
  } as never;
}

describe("useDesignTab", () => {
  it("creates a project carrying the brief for its runtime and opens it", async () => {
    const store = fakeStore({
      createChatProject: { project: { id: "p1", workspaceRoot: "/projects/p1" } }
    });
    let shell: AppShellState = { ...INITIAL_APP_SHELL, surface: "chat", designTab: true };
    const setShell = vi.fn((next: AppShellState | ((prev: AppShellState) => AppShellState)) => {
      shell = typeof next === "function" ? next(shell) : next;
    });
    const props = {
      chatStore: store as never,
      view: view("/chat"),
      shell,
      setShell: setShell as never,
      projects: [],
      refreshProjects: vi.fn(async () => {}),
      exportArtifact: vi.fn(async () => null)
    };
    const { result } = renderHook((p: typeof props) => useDesignTab(p), {
      initialProps: props
    });
    expect(result.current.overview).not.toBeNull();

    await act(async () => {
      result.current.overview!.props.onCreate({
        brief: "Fitness onboarding",
        outputType: "app_mockup"
      });
    });
    await waitFor(() => expect(shell.designProjectId).toBe("p1"));
    const create = store.calls.find((call) => call.method === "createChatProject");
    expect(create?.params).toMatchObject({
      name: "Fitness onboarding",
      brief: "Fitness onboarding",
      design: { outputType: "app_mockup" }
    });
    // The project's runtime sends the brief; the client never does.
    expect(store.calls.some((call) => call.method === "sendMessage")).toBe(false);
  });

  it("hands the picked brief files to the new project before opening it", async () => {
    const store = fakeStore({
      createChatProject: { project: { id: "p1", workspaceRoot: "/projects/p1" } }
    });
    let shell: AppShellState = { ...INITIAL_APP_SHELL, surface: "chat", designTab: true };
    const setShell = vi.fn((next: AppShellState | ((prev: AppShellState) => AppShellState)) => {
      shell = typeof next === "function" ? next(shell) : next;
    });
    const attach = vi
      .fn()
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: false, error: "too large" });
    const props = {
      chatStore: store as never,
      view: view("/chat"),
      shell,
      setShell: setShell as never,
      projects: [],
      refreshProjects: vi.fn(async () => {}),
      exportArtifact: vi.fn(async () => null),
      briefFiles: { pick: vi.fn(async () => []), attach }
    };
    const { result } = renderHook((p: typeof props) => useDesignTab(p), { initialProps: props });
    expect(result.current.overview!.props.onPickBriefFiles).toBe(props.briefFiles.pick);
    await act(async () => {
      result.current.overview!.props.onCreate({
        brief: "Site",
        outputType: "website",
        files: [
          { grantId: "g1", name: "screen.png" },
          { grantId: "g2", name: "huge.mov" }
        ]
      });
    });
    await waitFor(() => expect(shell.designProjectId).toBe("p1"));
    expect(attach.mock.calls).toEqual([
      ["c1", "p1", "g1"],
      ["c1", "p1", "g2"]
    ]);
  });

  it("imports a picked design system into the library, reloads the catalog and removes it", async () => {
    const store = fakeStore({
      getDesignPack: {
        outputTypes: {},
        designSystems: [{ id: "acme", title: "Acme", swatches: ["#D9480F"], imported: true }]
      },
      removeDesignSystem: { success: true }
    });
    const shell: AppShellState = { ...INITIAL_APP_SHELL, surface: "chat", designTab: true };
    const picked = { grantId: "g1", name: "Acme.zip", directory: false };
    const run = vi
      .fn()
      .mockResolvedValueOnce({ success: false, error: "No design system found" })
      .mockResolvedValueOnce({ success: true, systemId: "acme" });
    const props = {
      chatStore: store as never,
      view: view("/chat"),
      shell,
      setShell: vi.fn() as never,
      projects: [],
      refreshProjects: vi.fn(async () => {}),
      exportArtifact: vi.fn(async () => null),
      designSystemImport: { pick: vi.fn(async () => picked), run }
    };
    const { result } = renderHook((p: typeof props) => useDesignTab(p), { initialProps: props });

    let id: string | null = "unset";
    await act(async () => {
      id = await result.current.overview!.props.onImportDesignSystem!(false);
    });
    expect(id).toBeNull();
    expect(run).toHaveBeenCalledWith("c1", picked);
    expect(result.current.overview!.props.error).toBe(
      "“Acme.zip” was not imported: No design system found"
    );

    const packLoads = (): number =>
      store.calls.filter((call) => call.method === "getDesignPack").length;
    const before = packLoads();
    await act(async () => {
      id = await result.current.overview!.props.onImportDesignSystem!(false);
    });
    expect(id).toBe("acme");
    expect(result.current.overview!.props.error).toBeNull();
    expect(packLoads()).toBe(before + 1);
    expect(result.current.overview!.props.pack.designSystems[0]).toMatchObject({
      id: "acme",
      imported: true
    });

    await act(async () => {
      result.current.overview!.props.onRemoveDesignSystem!("acme");
    });
    await waitFor(() => expect(packLoads()).toBe(before + 2));
    expect(store.calls.find((call) => call.method === "removeDesignSystem")?.params).toEqual({
      id: "acme"
    });
  });

  it("follows the newest page in the native preview frame", async () => {
    const store = fakeStore({
      listChatArtifactPreviews: {
        units: [
          {
            sessionId: "sess-1",
            unit: "artifacts/deck",
            modifiedAt: 5,
            pages: [
              {
                ref: "artifacts/deck/deck.html",
                absolutePath: "/projects/p1/chats/sess-1/artifacts/deck/deck.html",
                modifiedAt: 5
              }
            ]
          }
        ]
      }
    });
    const shell: AppShellState = {
      ...INITIAL_APP_SHELL,
      surface: "chat",
      designTab: true,
      designProjectId: "p1"
    };
    const port = framePort();
    const { result } = renderHook(() =>
      useDesignTab({
        chatStore: store as never,
        view: view("/projects/p1", 3),
        shell,
        setShell: vi.fn(),
        projects: [
          { id: "p1", name: "Deck", workspaceRoot: "/projects/p1", design: { outputType: "deck" } }
        ],
        refreshProjects: vi.fn(async () => {}),
        exportArtifact: vi.fn(async () => null),
        framePort: port
      })
    );
    expect(result.current.overview).toBeNull();
    await waitFor(() =>
      expect(result.current.selectedPageId).toBe("sess-1/artifacts/deck/deck.html")
    );
    expect(store.calls).toContainEqual({
      method: "listChatArtifactPreviews",
      params: { sessionId: "sess-1", scope: "project" }
    });
    await waitFor(() =>
      expect(result.current.pane.frame?.src).toBe(
        `mokun-design://localhost/${"a".repeat(32)}/artifacts/deck/deck.html?r=0`
      )
    );
    expect(port.staged).toEqual([["c1", "sess-1", "artifacts/deck/deck.html"]]);
    // The browser pane is never driven for the Design tab.
    expect(store.calls.some((call) => call.method.startsWith("browserPane"))).toBe(false);
    expect(result.current.previewBar).not.toBeNull();
  });

  it("shows the page a streaming write is drafting, and the page itself once the write lands", async () => {
    const store = fakeStore({
      listChatArtifactPreviews: {
        units: [
          {
            sessionId: "sess-1",
            unit: "artifacts/deck",
            modifiedAt: 5,
            pages: [
              {
                ref: "artifacts/deck/deck.html",
                absolutePath: "/projects/p1/chats/sess-1/artifacts/deck/deck.html",
                modifiedAt: 5
              }
            ]
          }
        ]
      }
    });
    const port = framePort();
    const writing = (revision: number) =>
      ({
        ...(view("/projects/p1", 3) as never as { stream: object }),
        connection: "ready",
        focusedSessionId: "sess-1",
        stream: {
          ...(view("/projects/p1", 3) as never as { stream: object }).stream,
          liveTurn: {
            turnId: "t1",
            startedAt: 1,
            steps: [
              {
                id: "step-1",
                phase: "running",
                designDraft: { ref: "artifacts/next/next.html", revision, startedAt: 9 }
              }
            ]
          }
        }
      }) as never;
    const props = (current: never) => ({
      chatStore: store as never,
      view: current,
      shell: {
        ...INITIAL_APP_SHELL,
        surface: "chat" as const,
        designTab: true,
        designProjectId: "p1"
      },
      setShell: vi.fn(),
      projects: [
        { id: "p1", name: "Deck", workspaceRoot: "/projects/p1", design: { outputType: "deck" } }
      ],
      refreshProjects: vi.fn(async () => {}),
      exportArtifact: vi.fn(async () => null),
      framePort: port
    });
    const { result, rerender } = renderHook(
      (p: ReturnType<typeof props>) => useDesignTab(p as never),
      { initialProps: props(view("/projects/p1", 3)) }
    );
    await waitFor(() => expect(result.current.pane.frame?.src).toContain("deck.html?r=0"));
    expect(result.current.pane.frame?.drafting).toBe(false);

    act(() => store.publish(writing(1)));
    rerender(props(writing(1)));
    await waitFor(() =>
      expect(result.current.pane.frame?.src).toContain("next.html?draft=1&rev=1&r=1")
    );
    expect(port.staged.at(-1)).toEqual(["c1", "sess-1", "artifacts/next/next.html"]);
    expect(result.current.pane.frame?.drafting).toBe(true);
    expect(result.current.pane.frame?.picking).toBe(false);

    act(() => store.publish(view("/projects/p1", 4)));
    rerender(props(view("/projects/p1", 4)));
    await waitFor(() => expect(result.current.pane.frame?.src).toContain("deck.html?r=2"));
    expect(result.current.pane.frame?.drafting).toBe(false);
  });

  it("shows a direction page a sub-agent is writing, as it streams", async () => {
    const store = fakeStore({
      listChatArtifactPreviews: {
        units: [
          {
            sessionId: "sess-1",
            unit: "artifacts/dir",
            modifiedAt: 5,
            pages: [
              {
                ref: "artifacts/dir/a.html",
                absolutePath: "/projects/p1/chats/sess-1/artifacts/dir/a.html",
                modifiedAt: 5
              }
            ]
          }
        ]
      }
    });
    const port = framePort();
    const writing = (revision: number) => {
      const base = view("/projects/p1", 3) as never as { stream: object };
      return {
        ...base,
        connection: "ready",
        focusedSessionId: "sess-1",
        stream: {
          ...base.stream,
          messages: [
            {
              id: "run-1",
              order: 2,
              role: "system",
              subAgentRun: {
                agentId: "dir-b",
                status: "running",
                steps: [
                  {
                    id: "w",
                    phase: "running",
                    designDraft: { ref: "artifacts/dir/b.html", revision, startedAt: 9 }
                  }
                ]
              }
            }
          ]
        }
      } as never;
    };
    const props = (current: never) => ({
      chatStore: store as never,
      view: current,
      shell: {
        ...INITIAL_APP_SHELL,
        surface: "chat" as const,
        designTab: true,
        designProjectId: "p1"
      },
      setShell: vi.fn(),
      projects: [
        { id: "p1", name: "Dir", workspaceRoot: "/projects/p1", design: { outputType: "deck" } }
      ],
      refreshProjects: vi.fn(async () => {}),
      exportArtifact: vi.fn(async () => null),
      framePort: port
    });
    const { result, rerender } = renderHook(
      (p: ReturnType<typeof props>) => useDesignTab(p as never),
      { initialProps: props(view("/projects/p1", 3)) }
    );
    await waitFor(() => expect(result.current.pane.frame?.src).toContain("a.html?r=0"));

    act(() => store.publish(writing(2)));
    rerender(props(writing(2)));
    await waitFor(() =>
      expect(result.current.pane.frame?.src).toContain("b.html?draft=1&rev=2&r=1")
    );
    expect(port.staged.at(-1)).toEqual(["c1", "sess-1", "artifacts/dir/b.html"]);
    expect(result.current.pane.frame?.drafting).toBe(true);
  });

  it("undoes the shown page with the chord, in its chat, and loads it again", async () => {
    const store = fakeStore({
      listChatArtifactPreviews: {
        units: [
          {
            sessionId: "sess-1",
            unit: "artifacts/deck",
            modifiedAt: 5,
            pages: [
              {
                ref: "artifacts/deck/deck.html",
                absolutePath: "/projects/p1/chats/sess-1/artifacts/deck/deck.html",
                modifiedAt: 5
              }
            ]
          }
        ]
      },
      designPageHistory: {
        success: true,
        changes: [{ id: "r4", source: "user", kind: "edit", label: "Move", startedAt: 1 }],
        redo: [],
        busy: false,
        intact: true
      },
      undoDesignPage: { success: true, modifiedAtMs: 6 }
    });
    const port = framePort();
    const { result } = renderHook(() =>
      useDesignTab({
        chatStore: store as never,
        view: view("/projects/p1", 3),
        shell: {
          ...INITIAL_APP_SHELL,
          surface: "chat",
          designTab: true,
          designProjectId: "p1"
        },
        setShell: vi.fn(),
        projects: [
          { id: "p1", name: "Deck", workspaceRoot: "/projects/p1", design: { outputType: "deck" } }
        ],
        refreshProjects: vi.fn(async () => {}),
        exportArtifact: vi.fn(async () => null),
        framePort: port
      })
    );
    await waitFor(() => expect(result.current.pane.frame?.src).toContain("deck.html?r=0"));
    await waitFor(() =>
      expect(store.calls.some((c) => c.method === "designPageHistory")).toBe(true)
    );
    await act(async () => {
      await Promise.resolve();
    });
    // The toolbar's Undo is enabled; Redo has nothing to redo, so it is disabled.
    const bar = render(result.current.previewBar!);
    expect((bar.getByRole("button", { name: "Undo" }) as HTMLButtonElement).disabled).toBe(false);
    expect((bar.getByRole("button", { name: "Redo" }) as HTMLButtonElement).disabled).toBe(true);
    bar.unmount();
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "z", code: "KeyZ", metaKey: true, bubbles: true })
      );
    });
    await waitFor(() =>
      expect(store.calls).toContainEqual({
        method: "undoDesignPage",
        params: { ref: "artifacts/deck/deck.html", expectedId: "r4" }
      })
    );
    await waitFor(() => expect(result.current.pane.frame?.src).toContain("deck.html?r=1"));

    // The chord typed inside the page reaches the same history; Redo has nothing to give.
    const undos = () => store.calls.filter((c) => c.method === "undoDesignPage").length;
    await waitFor(() => expect(undos()).toBe(1));
    act(() => {
      result.current.pane.frame!.onAgentMessage({ type: "historyKey", direction: "redo" });
      result.current.pane.frame!.onAgentMessage({ type: "historyKey", direction: "undo" });
    });
    await waitFor(() => expect(undos()).toBe(2));
    expect(store.calls.some((c) => c.method === "redoDesignPage")).toBe(false);
  });

  it("shows a picked variant without swapping the conversation", async () => {
    const page = (name: string, modifiedAt: number, sessionId: string) => ({
      ref: `artifacts/deck/${name}.html`,
      absolutePath: `/p/${sessionId}/${name}.html`,
      modifiedAt
    });
    const store = fakeStore({
      listChatArtifactPreviews: {
        units: [
          {
            sessionId: "sess-1",
            unit: "artifacts/deck",
            modifiedAt: 5,
            pages: [page("a", 5, "sess-1")]
          },
          {
            sessionId: "sess-2",
            unit: "artifacts/deck",
            modifiedAt: 4,
            pages: [page("b", 4, "sess-2")]
          }
        ]
      }
    });
    const selectSession = vi.fn(async () => undefined);
    const port = framePort();
    const { result } = renderHook(() =>
      useDesignTab({
        chatStore: store as never,
        view: view("/projects/p1", 3),
        shell: { ...INITIAL_APP_SHELL, surface: "chat", designTab: true, designProjectId: "p1" },
        setShell: vi.fn(),
        projects: [
          { id: "p1", name: "Deck", workspaceRoot: "/projects/p1", design: { outputType: "deck" } }
        ],
        refreshProjects: vi.fn(async () => {}),
        exportArtifact: vi.fn(async () => null),
        selectSession,
        framePort: port
      })
    );
    await waitFor(() => expect(result.current.selectedPageId).toBe("sess-1/artifacts/deck/a.html"));
    act(() => result.current.selectPage("sess-2/artifacts/deck/b.html"));
    // The picked page is staged from the chat that wrote it; the old one is released.
    await waitFor(() =>
      expect(port.staged.at(-1)).toEqual(["c1", "sess-2", "artifacts/deck/b.html"])
    );
    await waitFor(() => expect(port.release).toHaveBeenCalled());
    expect(selectSession).not.toHaveBeenCalled();
  });

  it("leaves the browser to the user in the Chat tab, even with a design project open", () => {
    const store = fakeStore({});
    const { result } = renderHook(() =>
      useDesignTab({
        chatStore: store as never,
        view: view("/projects/p1"),
        shell: { ...INITIAL_APP_SHELL, surface: "chat", designTab: false, designProjectId: "p1" },
        setShell: vi.fn(),
        projects: [
          { id: "p1", name: "Deck", workspaceRoot: "/projects/p1", design: { outputType: "deck" } }
        ],
        refreshProjects: vi.fn(async () => {}),
        exportArtifact: vi.fn(async () => null)
      })
    );
    expect(result.current.project).toBeNull();
    expect(result.current.previewBar).toBeNull();
    expect(store.calls.some((call) => call.method === "listChatArtifactPreviews")).toBe(false);
  });

  describe("folders in the sidebar", () => {
    const FOLDERS = [
      {
        id: "f1",
        name: "Brand X",
        createdAt: 1,
        updatedAt: 1,
        readOnlyPathCount: 0,
        documentCount: 0
      }
    ];
    const DESIGNS = [
      {
        id: "p1",
        name: "Landing",
        workspaceRoot: "/projects/p1",
        design: { outputType: "website", folderId: "f1" }
      },
      { id: "p2", name: "Deck", workspaceRoot: "/projects/p2", design: { outputType: "deck" } }
    ];

    function mount(store: ReturnType<typeof fakeStore>, shell: AppShellState) {
      const refreshProjects = vi.fn(async () => {});
      const hook = renderHook(() =>
        useDesignTab({
          chatStore: store as never,
          view: view("/projects/p2"),
          shell,
          setShell: vi.fn(),
          projects: DESIGNS,
          designFolders: FOLDERS,
          refreshProjects,
          exportArtifact: vi.fn(async () => null),
          framePort: framePort()
        })
      );
      return { hook, refreshProjects };
    }

    const designShell = (designProjectId: string | null): AppShellState => ({
      ...INITIAL_APP_SHELL,
      surface: "chat",
      designTab: true,
      designProjectId
    });

    beforeEach(() => localStorage.clear());

    it("builds the tree: the folder with its design, the loose one, the overview header", () => {
      const { hook } = mount(fakeStore({}), designShell(null));
      const sidebar = hook.result.current.sidebar!;
      expect(sidebar.model.folders.map((entry) => entry.designs.map((d) => d.id))).toEqual([
        ["p1"]
      ]);
      expect(sidebar.model.loose.map((d) => d.id)).toEqual(["p2"]);
      expect(sidebar.header).toMatchObject({ title: "Designs", subtitle: "1 project · 2 designs" });
      expect(sidebar.chatsReady).toBe(false);
    });

    it("opens the folder of the design that opens and says the runtime serves its chats", () => {
      const store = fakeStore({});
      const shell = designShell("p1");
      const hook = renderHook(() =>
        useDesignTab({
          chatStore: store as never,
          view: view("/projects/p1"),
          shell,
          setShell: vi.fn(),
          projects: DESIGNS,
          designFolders: FOLDERS,
          refreshProjects: vi.fn(async () => {}),
          exportArtifact: vi.fn(async () => null),
          framePort: framePort()
        })
      );
      const sidebar = hook.result.current.sidebar!;
      expect(sidebar.expanded.has("f1")).toBe(true);
      expect(sidebar.chatsReady).toBe(true);
      expect(sidebar.header).toMatchObject({ title: "Landing", subtitle: "Brand X · Website" });
      expect(JSON.parse(localStorage.getItem("mokun.designFolderExpanded") ?? "[]")).toEqual([
        "f1"
      ]);
    });

    it("creates the next design in the folder 'New design here' chose, once", async () => {
      const store = fakeStore({
        createChatProject: { project: { id: "p3", workspaceRoot: "/projects/p3" } }
      });
      const { hook } = mount(store, designShell(null));
      act(() => hook.result.current.sidebar!.onNewDesign("f1"));
      expect(hook.result.current.overview!.props.folder).toMatchObject({ id: "f1" });
      expect(hook.result.current.overview!.props.focusRequest).toBe(1);
      await act(async () => {
        await hook.result.current.overview!.props.onCreate({
          brief: "Site",
          outputType: "website",
          folderId: "f1"
        });
      });
      expect(store.calls.find((call) => call.method === "createChatProject")?.params).toMatchObject(
        {
          design: { outputType: "website", folderId: "f1" }
        }
      );
      await waitFor(() => expect(hook.result.current.overview!.props.folder).toBeNull());
    });

    it("moves a design into a folder and opens that folder", async () => {
      const store = fakeStore({ moveDesignToFolder: { success: true } });
      const { hook, refreshProjects } = mount(store, designShell(null));
      act(() => hook.result.current.sidebar!.onMoveDesign("p2", "f1"));
      await waitFor(() =>
        expect(store.calls).toContainEqual({
          method: "moveDesignToFolder",
          params: { id: "p2", folderId: "f1" }
        })
      );
      await waitFor(() => expect(hook.result.current.sidebar!.expanded.has("f1")).toBe(true));
      expect(refreshProjects).toHaveBeenCalled();
    });

    it("reads the covers for the sidebar while a design is open", async () => {
      const store = fakeStore({});
      mount(store, designShell("p1"));
      await waitFor(() =>
        expect(store.calls.filter((call) => call.method === "getDesignProjectCover")).toHaveLength(
          2
        )
      );
    });
  });
});
