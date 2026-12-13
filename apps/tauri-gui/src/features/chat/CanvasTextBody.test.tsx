// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { PreviewHandle } from "../../infrastructure/tauri/desktop-bridge.js";
import type { ArtifactPreviewLoader } from "../inspector/ArtifactPreview.js";
import { usePreviewText } from "./CanvasTextBody.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function textLoader(files: Record<string, Promise<string>>): ArtifactPreviewLoader {
  return {
    prepare: vi.fn(
      async (sessionId: string, relativePath: string): Promise<PreviewHandle> => ({
        previewId: relativePath,
        sessionId,
        relativePath,
        mimeType: "text/plain",
        kind: "text",
        byteLength: 0
      })
    ),
    read: vi.fn(async (handle: PreviewHandle) => ({
      mimeType: "text/plain",
      kind: "text" as const,
      bytes: new TextEncoder().encode(await files[handle.relativePath]!)
    })),
    close: vi.fn().mockResolvedValue(undefined)
  };
}

describe("usePreviewText", () => {
  it("shows loading, not the previous file, while another path loads", async () => {
    const second = deferred<string>();
    const loader = textLoader({
      "notes/a.txt": Promise.resolve("text of a"),
      "notes/b.txt": second.promise
    });
    const { result, rerender } = renderHook(({ path }) => usePreviewText(loader, "s1", path, 0), {
      initialProps: { path: "notes/a.txt" }
    });
    await waitFor(() => expect(result.current).toEqual({ status: "ready", text: "text of a" }));

    rerender({ path: "notes/b.txt" });
    expect(result.current).toEqual({ status: "loading" });

    await act(async () => second.resolve("text of b"));
    await waitFor(() => expect(result.current).toEqual({ status: "ready", text: "text of b" }));
  });

  it("ignores a late result of the file that was left", async () => {
    const first = deferred<string>();
    const loader = textLoader({
      "notes/a.txt": first.promise,
      "notes/b.txt": Promise.resolve("text of b")
    });
    const { result, rerender } = renderHook(({ path }) => usePreviewText(loader, "s1", path, 0), {
      initialProps: { path: "notes/a.txt" }
    });
    rerender({ path: "notes/b.txt" });
    await waitFor(() => expect(result.current).toEqual({ status: "ready", text: "text of b" }));

    await act(async () => first.resolve("text of a"));
    expect(result.current).toEqual({ status: "ready", text: "text of b" });
  });

  it("keeps the text on screen while the same file reloads", async () => {
    const reload = deferred<string>();
    const files: Record<string, Promise<string>> = { "notes/a.txt": Promise.resolve("v1") };
    const loader = textLoader(files);
    const { result, rerender } = renderHook(
      ({ revision }) => usePreviewText(loader, "s1", "notes/a.txt", revision),
      { initialProps: { revision: 0 } }
    );
    await waitFor(() => expect(result.current).toEqual({ status: "ready", text: "v1" }));

    files["notes/a.txt"] = reload.promise;
    rerender({ revision: 1 });
    expect(result.current).toEqual({ status: "ready", text: "v1" });
    await act(async () => reload.resolve("v2"));
    await waitFor(() => expect(result.current).toEqual({ status: "ready", text: "v2" }));
  });
});
