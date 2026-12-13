// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ChatStore } from "../application/chat-store.js";
import { canvasPageRef, useCanvasPageKind } from "./use-canvas-page-kind.js";

function fakeStore(answer: (params: { ref: string }) => unknown) {
  const calls: Array<{ method: string; params: { ref: string }; options: unknown }> = [];
  const executeRaw = vi.fn(
    async (method: string, params: { ref: string }, options?: unknown): Promise<unknown> => {
      calls.push({ method, params, options });
      return { kind: "ok" as const, id: "1", result: answer(params) };
    }
  );
  return { store: { executeRaw } as unknown as ChatStore, calls };
}

describe("canvasPageRef", () => {
  it("writes a pinned HTML file as the ref the runtime reads, and nothing else", () => {
    expect(canvasPageRef("artifacts/site/index.html")).toBe("artifacts/site/index.html");
    expect(canvasPageRef("/Users/me/repo/.mokun/mockups/a/index.html")).toBe(
      "@fs/Users/me/repo/.mokun/mockups/a/index.html"
    );
    expect(canvasPageRef("C:\\repo\\site\\index.htm")).toBe("@fs/C:/repo/site/index.htm");
    expect(canvasPageRef("artifacts/q/Review.PPTX")).toBe("artifacts/q/Review.PPTX");
    expect(canvasPageRef("/Users/me/repo/docs/review.pptx")).toBe(
      "@fs/Users/me/repo/docs/review.pptx"
    );
    expect(canvasPageRef("artifacts/review.potx")).toBeNull();
    expect(canvasPageRef("artifacts/notes.md")).toBeNull();
    expect(canvasPageRef(null)).toBeNull();
  });
});

describe("useCanvasPageKind", () => {
  const run = (store: ChatStore, path: string | null, stamp = "1") =>
    renderHook(
      (props: { path: string | null; stamp: string }) =>
        useCanvasPageKind({ chatStore: store, sessionId: "s1", ...props }),
      {
        initialProps: { path, stamp }
      }
    );

  it("has no kind until the runtime named it, then the kind and the page's write time", async () => {
    const { store, calls } = fakeStore(() => ({
      success: true,
      kind: "code.mockup",
      modifiedAtMs: 42
    }));
    const { result } = run(store, "/Users/me/repo/.mokun/mockups/a/index.html");
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current?.kind).toBe("code.mockup"));
    expect(result.current).toEqual({
      ref: "@fs/Users/me/repo/.mokun/mockups/a/index.html",
      kind: "code.mockup",
      modifiedAtMs: 42
    });
    expect(calls).toEqual([
      {
        method: "canvasPageKind",
        params: { ref: "@fs/Users/me/repo/.mokun/mockups/a/index.html" },
        options: { sessionId: "s1" }
      }
    ]);
  });

  it("asks nothing for a file that is no page", () => {
    const { store, calls } = fakeStore(() => ({}));
    const { result } = run(store, "artifacts/notes.md");
    expect(result.current).toBeNull();
    expect(calls).toEqual([]);
  });

  it("reads the answer again when the file changes", async () => {
    let at = 1;
    const { store, calls } = fakeStore(() => ({
      success: true,
      kind: "chat.page",
      modifiedAtMs: at
    }));
    const { result, rerender } = run(store, "artifacts/site/index.html");
    await waitFor(() => expect(result.current?.modifiedAtMs).toBe(1));
    at = 2;
    rerender({ path: "artifacts/site/index.html", stamp: "2" });
    await waitFor(() => expect(result.current?.modifiedAtMs).toBe(2));
    expect(calls).toHaveLength(2);
  });

  it("never lends one page's kind to another page", async () => {
    const { store } = fakeStore((params) =>
      params.ref.startsWith("library/")
        ? { success: true, kind: "design.page", modifiedAtMs: 1 }
        : { success: true, kind: "chat.page", modifiedAtMs: 1 }
    );
    const { result, rerender } = run(store, "artifacts/a/index.html");
    await waitFor(() => expect(result.current?.kind).toBe("chat.page"));
    rerender({ path: "library/b/index.html", stamp: "1" });
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current?.kind).toBe("design.page"));
  });

  it("names no kind for a page the runtime refuses", async () => {
    const { store, calls } = fakeStore(() => ({ success: false, code: "page_not_found" }));
    const { result } = run(store, "/Users/me/repo/notes.html");
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(result.current).toBeNull();
  });
});
