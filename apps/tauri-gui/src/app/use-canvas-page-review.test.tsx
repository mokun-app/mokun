// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ChatStore } from "../application/chat-store.js";
import { readDesignPreviews } from "../domain/design-catalog.js";
import type { PageKind } from "../ui/actions/ui-page-kinds.js";
import { useCanvasPageReview } from "./use-canvas-page-review.js";

const PAGE = "artifacts/deck/index.html";
const MOCKUP = "@fs/Users/me/repo/.mokun/mockups/home/index.html";

function listing(offered: boolean) {
  return readDesignPreviews({
    units: [
      {
        sessionId: "s1",
        unit: "artifacts/deck",
        pages: [{ ref: PAGE, absolutePath: `/c/${PAGE}`, ...(offered ? { medium: "deck" } : {}) }]
      }
    ]
  });
}

function fakeStore(answer: (method: string) => unknown = () => ({ success: true })) {
  const calls: Array<{ method: string; params: unknown; options: unknown }> = [];
  const executeRaw = vi.fn(async (method: string, params?: unknown, options?: unknown) => {
    calls.push({ method, params, options });
    return { kind: "ok" as const, id: "1", result: answer(method) };
  });
  const sendMessage = vi.fn(async () => ({ ok: true as const }));
  return { store: { executeRaw, sendMessage } as unknown as ChatStore, calls, sendMessage };
}

const facts = (ref: string, kind: PageKind) => ({ ref, kind, modifiedAtMs: 7 });

function run(
  store: ChatStore,
  options: { page?: ReturnType<typeof facts> | null; offered?: boolean; drafting?: boolean } = {}
) {
  return renderHook(
    (props: { page: ReturnType<typeof facts> | null }) =>
      useCanvasPageReview({
        chatStore: store,
        sessionId: "s1",
        facts: props.page,
        units: listing(options.offered ?? true),
        revision: 1,
        filesRevision: 0,
        generating: false,
        drafting: options.drafting ?? false,
        adoptReference: () => ({ ok: true }),
        visible: true
      }),
    { initialProps: { page: options.page === undefined ? facts(PAGE, "chat.page") : options.page } }
  );
}

describe("useCanvasPageReview", () => {
  it("is idle until the runtime named the page, and for a kind without comments", () => {
    const { store, calls } = fakeStore();
    expect(run(store, { page: null }).result.current).toBeUndefined();
    expect(run(store, { page: facts("@fs/Users/me/a.html", "repo.page") }).result.current).toBe(
      undefined
    );
    expect(calls).toEqual([]);
  });

  it("reads the pinned page's pins in its chat", async () => {
    const { store, calls } = fakeStore((method) =>
      method === "listArtifactComments" ? { success: true, revision: 2, comments: [] } : {}
    );
    const { result } = run(store);
    expect(result.current?.target).toEqual({ sessionId: "s1", ref: PAGE });
    expect(result.current?.kind).toBe("chat.page");
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: "listArtifactComments",
        params: { sessionId: "s1", path: PAGE },
        options: undefined
      })
    );
    await waitFor(() => expect(result.current?.comments.pins.revision).toBe(2));
  });

  it("gives a code mockup pins, versions, history and edit, but no improve", async () => {
    const { store, calls } = fakeStore((method) =>
      method === "listArtifactComments" ? { success: true, revision: 1, comments: [] } : {}
    );
    const { result } = run(store, { page: facts(MOCKUP, "code.mockup") });
    expect(result.current?.target).toEqual({ sessionId: "s1", ref: MOCKUP });
    expect(result.current?.history).not.toBeNull();
    expect(result.current?.edit).not.toBeNull();
    expect(result.current?.request).toBeNull();
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: "listArtifactComments",
        params: { sessionId: "s1", path: MOCKUP },
        options: undefined
      })
    );
    act(() => result.current?.versions.toggle());
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: "listDesignPageVersions",
        params: { ref: MOCKUP },
        options: { sessionId: "s1" }
      })
    );
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: "designPageHistory",
        params: { ref: MOCKUP },
        options: { sessionId: "s1" }
      })
    );
  });

  it("names the runtime's write time as the baseline of an edit", async () => {
    // A preview writes nothing, so its answer carries the page's unchanged write time.
    const { store, calls } = fakeStore((method) =>
      method === "editDesignPage" ? { success: true, modifiedAtMs: 7 } : {}
    );
    const { result } = run(store);
    act(() => {
      result.current?.edit?.beginEdit({
        anchor: {
          selector: "h1",
          label: "Heading · Hi",
          rect: { x: 0, y: 0, width: 1, height: 1 },
          viewport: { width: 1, height: 1 }
        },
        style: {}
      });
    });
    act(() => result.current?.edit?.setStyle?.("color", "#c00"));
    await act(async () => {
      await result.current?.edit?.flush();
    });
    const write = calls.find(
      (call) => call.method === "editDesignPage" && !(call.params as { preview?: boolean }).preview
    );
    expect(write?.params).toMatchObject({ ref: PAGE, expectedModifiedAtMs: 7 });
  });

  it("sends Improve to the page's chat once, only for a page the listing offers", async () => {
    const { store, calls } = fakeStore();
    const { result } = run(store);
    act(() => result.current?.request?.());
    await waitFor(() =>
      expect(calls.some((call) => call.method === "requestDesignAction")).toBe(true)
    );
    const sent = calls.find((call) => call.method === "requestDesignAction");
    expect(sent?.params).toMatchObject({ kind: "improve", ref: PAGE });
    expect(sent?.options).toEqual({ sessionId: "s1" });
    expect(run(fakeStore().store, { offered: false }).result.current?.request).toBeNull();
  });

  it("says why a request failed, on this page only", async () => {
    const { store } = fakeStore((method) =>
      method === "requestDesignAction" ? { success: false, error: "No page" } : {}
    );
    const { result, rerender } = run(store);
    act(() => result.current?.request?.());
    await waitFor(() => expect(result.current?.requestError?.text).toBe("No page"));
    act(() => result.current?.requestError?.dismiss());
    expect(result.current?.requestError).toBeNull();
    act(() => result.current?.request?.());
    await waitFor(() => expect(result.current?.requestError).not.toBeNull());
    rerender({ page: facts("artifacts/other/index.html", "chat.page") });
    expect(result.current?.requestError).toBeNull();
  });

  it("ends a comment pick when the page starts being written", async () => {
    const { store } = fakeStore();
    const { result, rerender } = renderHook(
      (props: { drafting: boolean }) =>
        useCanvasPageReview({
          chatStore: store,
          sessionId: "s1",
          facts: facts(PAGE, "chat.page"),
          units: [],
          revision: 1,
          filesRevision: 0,
          generating: false,
          drafting: props.drafting,
          adoptReference: () => ({ ok: true }),
          visible: true
        }),
      { initialProps: { drafting: false } }
    );
    act(() => result.current?.select.start("comment"));
    expect(result.current?.select.picking).toBe(true);
    rerender({ drafting: true });
    await waitFor(() => expect(result.current?.select.picking).toBe(false));
    expect(result.current?.drafting).toBe(true);
  });
});
