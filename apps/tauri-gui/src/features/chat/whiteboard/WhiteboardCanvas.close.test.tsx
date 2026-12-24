// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import { openBoards } from "./open-boards.js";
import { WhiteboardCanvas } from "./WhiteboardCanvas.js";
import type { WhiteboardHostDeps } from "./tauri-whiteboard-host.js";

interface FakeEditor {
  node: HTMLElement;
  /** Whether the node was still on the page when the flush began. */
  flushedOnPage: boolean[];
  answer: () => void;
  /** Sends a save to the host, as the editor's own autosave and retry do. */
  save: () => Promise<unknown>;
  destroy: ReturnType<typeof vi.fn>;
}

const fake = vi.hoisted(() => ({ editors: [] as unknown[] }));

vi.mock("@mokun/runtime/whiteboard-editor", () => ({
  normalizeWhiteboardSpec: (spec: unknown) => ({ spec }),
  mountWhiteboardEditor: (
    node: HTMLElement,
    options: { host: { save: (spec: unknown, base?: string) => Promise<unknown> } }
  ) => {
    const waiting: Array<() => void> = [];
    const editor = {
      node,
      flushedOnPage: [] as boolean[],
      answer: () => waiting.splice(0).forEach((done) => done()),
      save: () => options.host.save({}, "r1"),
      destroy: vi.fn()
    };
    fake.editors.push(editor);
    return {
      flush: () => {
        editor.flushedOnPage.push(node.isConnected);
        return new Promise<void>((resolve) => waiting.push(resolve));
      },
      destroy: editor.destroy,
      focus: () => undefined
    };
  }
}));

const editors = (): FakeEditor[] => fake.editors as FakeEditor[];

const deps: WhiteboardHostDeps = {
  execute: vi.fn(async (): Promise<ExecuteOutcome> => ({
    kind: "ok",
    id: "1",
    result: { success: true, spec: {}, revision: "r1" }
  })),
  sendMessage: vi.fn(async () => ({ ok: true, queued: false })),
  reveal: vi.fn(async () => undefined),
  openExternal: vi.fn(async () => undefined)
};

function canvas(path: string) {
  return (
    <WhiteboardCanvas
      mode="light"
      sessionId="s1"
      relativePath={path}
      deps={deps}
      fallback={<p>static</p>}
    />
  );
}

afterEach(async () => {
  cleanup();
  await act(async () => editors().forEach((editor) => editor.answer()));
  fake.editors.length = 0;
  vi.useRealTimers();
});

describe("a whiteboard going away", () => {
  it("flushes while still on the page and ends the editor once the host answered", async () => {
    const view = render(canvas("artifacts/a/index.html"));
    await waitFor(() => expect(editors()).toHaveLength(1));
    view.unmount();
    const [editor] = editors();
    expect(editor!.flushedOnPage).toEqual([true]);
    expect(editor!.destroy).not.toHaveBeenCalled();
    await act(async () => editor!.answer());
    await waitFor(() => expect(editor!.destroy).toHaveBeenCalled());
  });

  it("keeps the editor while a save is under way, however long it takes", async () => {
    const view = render(canvas("artifacts/b/index.html"));
    await waitFor(() => expect(editors()).toHaveLength(1));
    vi.useFakeTimers();
    view.unmount();
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(editors()[0]!.destroy).not.toHaveBeenCalled();
    expect(openBoards.isDirty()).toBe(true);
    await act(async () => editors()[0]!.answer());
    expect(editors()[0]!.destroy).toHaveBeenCalled();
    expect(openBoards.isDirty()).toBe(false);
  });

  it("stays unsaved after a refused save and ends when the retry lands", async () => {
    const answers: unknown[] = [{ success: false, error: "disk full" }, { success: true }];
    const execute = vi.mocked(deps.execute);
    const view = render(canvas("artifacts/r/index.html"));
    await waitFor(() => expect(editors()).toHaveLength(1));
    const editor = editors()[0]!;
    execute.mockImplementationOnce(async () => ({ kind: "ok", id: "2", result: answers[0] }));
    await act(async () => void (await editor.save()));
    view.unmount();
    await act(async () => editor.answer());
    // The quit still finds it, so the leave guard asks.
    expect(openBoards.isDirty()).toBe(true);
    expect(editor.destroy).not.toHaveBeenCalled();
    execute.mockImplementationOnce(async () => ({ kind: "ok", id: "3", result: answers[1] }));
    await act(async () => void (await editor.save()));
    expect(editor.destroy).toHaveBeenCalled();
    expect(openBoards.isDirty()).toBe(false);
  });

  it("flushes on an artifact switch and keeps the new board's editor", async () => {
    const view = render(canvas("artifacts/c/index.html"));
    await waitFor(() => expect(editors()).toHaveLength(1));
    view.rerender(canvas("artifacts/d/index.html"));
    await waitFor(() => expect(editors()).toHaveLength(2));
    const [first, second] = editors();
    expect(first!.flushedOnPage).toEqual([true]);
    await act(async () => first!.answer());
    expect(first!.destroy).toHaveBeenCalled();
    expect(second!.destroy).not.toHaveBeenCalled();
    expect(screen.getByTestId("whiteboard-editor").contains(second!.node)).toBe(true);
    expect(screen.getByTestId("whiteboard-editor").contains(first!.node)).toBe(false);
  });

  it("is waited for by a quit only after the user worked on it", async () => {
    render(canvas("artifacts/e/index.html"));
    await waitFor(() => expect(editors()).toHaveLength(1));
    expect(openBoards.isDirty()).toBe(false);
    fireEvent.pointerDown(editors()[0]!.node);
    expect(openBoards.isDirty()).toBe(true);
    let written = false;
    const flushing = openBoards.flush().then(() => (written = true));
    expect(written).toBe(false);
    await act(async () => {
      editors()[0]!.answer();
      await flushing;
    });
    expect(openBoards.isDirty()).toBe(false);
  });
});
