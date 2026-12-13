// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { localeParam } from "../domain/ui-locale.js";
import type { ChatStore } from "../application/chat-store.js";
import type { DesignViewState } from "../domain/design-view-state.js";
import { ipcFailure, useDesignPreviewActions } from "./use-design-preview-actions.js";

function setup(
  overrides: {
    executeRaw?: ChatStore["executeRaw"];
    exportArtifact?: () => Promise<string | null>;
    readView?: () => DesignViewState | undefined;
  } = {}
) {
  const chatStore = {
    executeRaw: overrides.executeRaw ?? vi.fn(async () => ({ kind: "ok", id: "1", result: {} }))
  } as unknown as ChatStore;
  const focusChat = vi.fn(async () => undefined);
  const exportArtifact = vi.fn(
    overrides.exportArtifact ?? (async () => "/Users/me/Desktop/deck.pdf")
  );
  const hook = renderHook(() =>
    useDesignPreviewActions({
      chatStore,
      projectId: "p1",
      connectionId: "c1",
      focusChat,
      exportArtifact,
      readView: overrides.readView
    })
  );
  return { hook, focusChat, chatStore, exportArtifact };
}

describe("useDesignPreviewActions", () => {
  it("reads failures from the envelope and from a success:false result", () => {
    expect(ipcFailure({ kind: "ok", result: { success: true } })).toBeNull();
    expect(ipcFailure({ kind: "ok", result: { success: false, error: "No page" } })).toBe(
      "No page"
    );
    expect(ipcFailure({ kind: "transportError", message: "offline" })).toBe("offline");
  });

  it("asks the runtime for an improvement in the page's chat, showing that chat first", async () => {
    const { hook, focusChat, chatStore } = setup();
    act(() =>
      hook.result.current.request("improve", { sessionId: "s2", ref: "artifacts/a/a.html" })
    );
    await waitFor(() =>
      expect(chatStore.executeRaw).toHaveBeenCalledWith(
        "requestDesignAction",
        {
          kind: "improve",
          ref: "artifacts/a/a.html",
          clientMessageId: expect.any(String),
          ...localeParam()
        },
        { sessionId: "s2" }
      )
    );
    expect(focusChat).toHaveBeenCalledWith("s2");
  });

  it("asks for a restyle with what changed, in the page's chat", async () => {
    const { hook, focusChat, chatStore } = setup();
    const changed = { components: ["Hero"], tokens: ["accent"] };
    act(() =>
      hook.result.current.request(
        "restyle",
        { sessionId: "s2", ref: "artifacts/a/a.html" },
        undefined,
        { changed }
      )
    );
    await waitFor(() =>
      expect(chatStore.executeRaw).toHaveBeenCalledWith(
        "requestDesignAction",
        {
          kind: "restyle",
          ref: "artifacts/a/a.html",
          changed,
          clientMessageId: expect.any(String),
          ...localeParam()
        },
        { sessionId: "s2" }
      )
    );
    expect(focusChat).toHaveBeenCalledWith("s2");
  });

  it("sends what the viewer shows with every request, and nothing when it shows nothing", async () => {
    const view = {
      slide: { index: 3, total: 9 },
      device: { name: "phone", width: 390, height: 844 }
    };
    const shown = setup({ readView: () => view });
    act(() =>
      shown.hook.result.current.request("improve", { sessionId: "s1", ref: "artifacts/a/a.html" })
    );
    await waitFor(() =>
      expect(shown.chatStore.executeRaw).toHaveBeenCalledWith(
        "requestDesignAction",
        expect.objectContaining({ kind: "improve", view }),
        { sessionId: "s1" }
      )
    );
    const plain = setup({ readView: () => undefined });
    act(() =>
      plain.hook.result.current.request("improve", { sessionId: "s1", ref: "artifacts/a/a.html" })
    );
    await waitFor(() => expect(plain.chatStore.executeRaw).toHaveBeenCalled());
    const params = vi.mocked(plain.chatStore.executeRaw).mock.calls[0]?.[1];
    expect(params).not.toHaveProperty("view");
  });

  it("names the same request again after a failure, another for another page", async () => {
    const calls: string[] = [];
    const executeRaw = vi.fn(async (_method: string, params?: unknown) => {
      calls.push((params as { clientMessageId: string }).clientMessageId);
      return calls.length === 1
        ? ({ kind: "ok", id: "1", result: { success: false, error: "busy" } } as const)
        : ({ kind: "ok", id: "1", result: { success: true } } as const);
    }) as unknown as ChatStore["executeRaw"];
    const { hook } = setup({ executeRaw });
    const page = { sessionId: "s1", ref: "artifacts/a/a.html" };
    act(() => hook.result.current.request("improve", page));
    await waitFor(() => expect(hook.result.current.error).toBe("busy"));
    act(() => hook.result.current.request("improve", page));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]).toBe(calls[0]);
    act(() =>
      hook.result.current.request("improve", { sessionId: "s1", ref: "artifacts/b/b.html" })
    );
    await waitFor(() => expect(calls).toHaveLength(3));
    expect(calls[2]).not.toBe(calls[0]);
  });

  it("blends two pages, naming the other page's chat when it is another one", async () => {
    const { hook, chatStore } = setup();
    act(() =>
      hook.result.current.request(
        "blend",
        { sessionId: "s1", ref: "artifacts/a/a.html" },
        { sessionId: "s3", ref: "artifacts/b/b.html" }
      )
    );
    await waitFor(() =>
      expect(chatStore.executeRaw).toHaveBeenCalledWith(
        "requestDesignAction",
        {
          kind: "blend",
          ref: "artifacts/a/a.html",
          otherRef: "artifacts/b/b.html",
          otherSessionId: "s3",
          clientMessageId: expect.any(String),
          ...localeParam()
        },
        { sessionId: "s1" }
      )
    );
  });

  it("confirms a saved export with its file name, and clears it on the next page", async () => {
    const { hook } = setup();
    act(() => hook.result.current.exportPage({ sessionId: "s1", ref: "a.html" }, "pdf"));
    await waitFor(() => expect(hook.result.current.notice).toBe("Saved the PDF as “deck.pdf”."));
    act(() => hook.result.current.dismissNotice());
    expect(hook.result.current.notice).toBeNull();
  });

  it("adds the runtime's note on an editable deck to the saved confirmation", async () => {
    const { hook } = setup({
      exportArtifact: (async (
        _connection: string,
        _session: string,
        _ref: string,
        _format: string,
        options: { onNote?: (note: string) => void }
      ) => {
        options.onNote?.("image-only-slides=2,5");
        return "/Users/me/Desktop/deck.pptx";
      }) as never
    });
    act(() => hook.result.current.exportPage({ sessionId: "s1", ref: "d.html" }, "pptx"));
    await waitFor(() =>
      expect(hook.result.current.notice).toBe(
        "Saved the PowerPoint as “deck.pptx”. Slides kept as pictures, not editable: 2, 5."
      )
    );
  });

  it("names a pictures-only PowerPoint like any other, and ignores a note it does not know", async () => {
    const { hook } = setup({
      exportArtifact: (async (
        _connection: string,
        _session: string,
        _ref: string,
        _format: string,
        options: { onNote?: (note: string) => void }
      ) => {
        options.onNote?.("something-new=1");
        return "/Users/me/Desktop/deck.pptx";
      }) as never
    });
    act(() => hook.result.current.exportPage({ sessionId: "s1", ref: "d.html" }, "pptx_image"));
    await waitFor(() =>
      expect(hook.result.current.notice).toBe("Saved the PowerPoint as “deck.pptx”.")
    );
  });

  it("asks a recording for its length and keeps it on the run", async () => {
    const { hook, exportArtifact } = setup({
      exportArtifact: () => new Promise<string | null>(() => undefined)
    });
    act(() => hook.result.current.exportPage({ sessionId: "s1", ref: "a.html" }, "mp4", 10));
    expect(exportArtifact).toHaveBeenCalledWith("c1", "s1", "a.html", "mp4", {
      duration: 10,
      signal: expect.any(AbortSignal),
      onNote: expect.any(Function)
    });
    expect(hook.result.current.exporting).toMatchObject({ format: "mp4", duration: 10 });
  });

  it("shows export progress, takes no second export and surfaces a failure", async () => {
    let fail: (cause: Error) => void = () => undefined;
    const { hook, exportArtifact } = setup({
      exportArtifact: () => new Promise<string | null>((_, reject) => (fail = reject))
    });
    const page = { sessionId: "s1", ref: "artifacts/a/a.html" };
    act(() => hook.result.current.exportPage(page, "pdf"));
    expect(hook.result.current.exporting?.format).toBe("pdf");
    act(() => hook.result.current.exportPage(page, "zip"));
    expect(exportArtifact).toHaveBeenCalledTimes(1);
    await act(async () => fail(new Error("disk full")));
    await waitFor(() => expect(hook.result.current.exporting).toBeNull());
    expect(hook.result.current.error).toBe("disk full");
  });

  it("adds a design system's page folder to the library in its chat, then reloads the pack", async () => {
    const executeRaw = vi.fn(async () => ({
      kind: "ok",
      id: "1",
      result: { success: true, id: "acme", title: "Acme" }
    }));
    const chatStore = { executeRaw } as unknown as ChatStore;
    const onLibraryChanged = vi.fn(async () => undefined);
    const hook = renderHook(() =>
      useDesignPreviewActions({
        chatStore,
        projectId: "p1",
        connectionId: "c1",
        focusChat: vi.fn(async () => undefined),
        exportArtifact: vi.fn(async () => null),
        onLibraryChanged
      })
    );
    act(() =>
      hook.result.current.addToLibrary({ sessionId: "s2", ref: "artifacts/acme/index.html" })
    );
    await waitFor(() =>
      expect(hook.result.current.notice).toBe("“Acme” is in your design systems.")
    );
    expect(executeRaw).toHaveBeenCalledWith(
      "addDesignSystemToLibrary",
      { ref: "artifacts/acme/index.html" },
      { sessionId: "s2" }
    );
    expect(onLibraryChanged).toHaveBeenCalledTimes(1);
  });

  it("names a retried action with the id of the failed attempt, and a new action with a new one", async () => {
    let outcome: unknown = { kind: "ok", id: "1", result: { success: false, error: "No page" } };
    const executeRaw = vi.fn(async () => outcome);
    const { hook } = setup({ executeRaw: executeRaw as never });
    const page = { sessionId: "s1", ref: "artifacts/a/a.html" };
    const idOf = (call: number): unknown =>
      (executeRaw.mock.calls[call] as unknown as [string, { clientMessageId: string }])[1]
        .clientMessageId;
    act(() => hook.result.current.request("improve", page));
    await waitFor(() => expect(hook.result.current.error).toBe("No page"));
    act(() => hook.result.current.request("improve", page));
    await waitFor(() => expect(executeRaw).toHaveBeenCalledTimes(2));
    expect(idOf(1)).toBe(idOf(0));
    outcome = { kind: "ok", id: "2", result: { success: true, duplicate: true } };
    act(() => hook.result.current.request("improve", page));
    await waitFor(() => expect(executeRaw).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(hook.result.current.error).toBeNull());
    act(() => hook.result.current.request("improve", page));
    await waitFor(() => expect(executeRaw).toHaveBeenCalledTimes(4));
    expect(idOf(3)).not.toBe(idOf(2));
  });

  it("shows a failure only on the page and version it happened on", async () => {
    const executeRaw = vi.fn(async () => ({
      kind: "ok",
      id: "1",
      result: { success: false, error: "No page" }
    }));
    const chatStore = { executeRaw } as unknown as ChatStore;
    const hook = renderHook(
      (props: { pageKey: string; version: string | null }) =>
        useDesignPreviewActions({
          chatStore,
          projectId: "p1",
          connectionId: "c1",
          focusChat: vi.fn(async () => undefined),
          exportArtifact: vi.fn(async () => null),
          ...props
        }),
      { initialProps: { pageKey: "s1/a.html", version: null as string | null } }
    );
    act(() => hook.result.current.request("improve", { sessionId: "s1", ref: "a.html" }));
    await waitFor(() => expect(hook.result.current.error).toBe("No page"));
    hook.rerender({ pageKey: "s1/b.html", version: null });
    expect(hook.result.current.error, "another page").toBeNull();
    hook.rerender({ pageKey: "s1/a.html", version: "run-1" });
    expect(hook.result.current.error, "an earlier version of it").toBeNull();
    hook.rerender({ pageKey: "s1/a.html", version: null });
    expect(hook.result.current.error).toBe("No page");
    act(() => hook.result.current.dismissError());
    expect(hook.result.current.error).toBeNull();
  });

  it("drops a request whose page the user left while the chat was brought forward", async () => {
    let bring: () => void = () => undefined;
    const executeRaw = vi.fn(async () => ({ kind: "ok", id: "1", result: { success: true } }));
    const chatStore = { executeRaw } as unknown as ChatStore;
    const hook = renderHook(
      (props: { pageKey: string }) =>
        useDesignPreviewActions({
          chatStore,
          projectId: "p1",
          connectionId: "c1",
          focusChat: () => new Promise<void>((resolve) => (bring = resolve)),
          exportArtifact: vi.fn(async () => null),
          ...props
        }),
      { initialProps: { pageKey: "s1/a.html" } }
    );
    act(() => hook.result.current.request("improve", { sessionId: "s1", ref: "a.html" }));
    hook.rerender({ pageKey: "s1/b.html" });
    await act(async () => bring());
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("films a recording in the preview's device, stills in none, and cancels through the signal", async () => {
    const seen: unknown[] = [];
    const chatStore = { executeRaw: vi.fn() } as unknown as ChatStore;
    const exportArtifact = vi.fn(
      (_c: string, _s: string, _r: string, _f: string, options: { signal?: AbortSignal }) => {
        seen.push(options);
        return new Promise<string | null>((resolve) =>
          options.signal?.addEventListener("abort", () => resolve(null))
        );
      }
    );
    const hook = renderHook(() =>
      useDesignPreviewActions({
        chatStore,
        projectId: "p1",
        connectionId: "c1",
        focusChat: vi.fn(async () => undefined),
        exportArtifact: exportArtifact as never,
        device: "phone"
      })
    );
    act(() => hook.result.current.exportPage({ sessionId: "s1", ref: "a.html" }, "pdf"));
    expect(seen[0]).not.toHaveProperty("device");
    act(() => hook.result.current.cancelExport());
    await waitFor(() => expect(hook.result.current.exporting).toBeNull());
    expect(hook.result.current.notice, "a cancelled export confirms nothing").toBeNull();
    act(() => hook.result.current.exportPage({ sessionId: "s1", ref: "a.html" }, "mp4", 5));
    expect(seen[1]).toMatchObject({ duration: 5, device: "phone" });
    act(() => hook.result.current.cancelExport());
    await waitFor(() => expect(hook.result.current.exporting).toBeNull());
  });

  it("takes no second add to the library while one is on its way", async () => {
    let finish: (value: unknown) => void = () => undefined;
    const executeRaw = vi.fn(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const chatStore = { executeRaw } as unknown as ChatStore;
    const hook = renderHook(() =>
      useDesignPreviewActions({
        chatStore,
        projectId: "p1",
        connectionId: "c1",
        focusChat: vi.fn(async () => undefined),
        exportArtifact: vi.fn(async () => null)
      })
    );
    const page = { sessionId: "s1", ref: "a.html" };
    act(() => hook.result.current.addToLibrary(page));
    act(() => hook.result.current.addToLibrary(page));
    expect(executeRaw).toHaveBeenCalledTimes(1);
    expect(hook.result.current.addingToLibrary).toBe(true);
    await act(async () =>
      finish({ kind: "ok", id: "1", result: { success: true, title: "Acme" } })
    );
    await waitFor(() => expect(hook.result.current.addingToLibrary).toBe(false));
  });
});
