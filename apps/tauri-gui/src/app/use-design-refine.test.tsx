// @vitest-environment jsdom
import { act, fireEvent, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useDesignRefine } from "./use-design-refine.js";

const change = { id: "r2", source: "model", kind: "run", label: "Bolder", startedAt: 1 };

function setup(overrides: Partial<Parameters<typeof useDesignRefine>[0]> = {}) {
  const calls: string[] = [];
  const chatStore = {
    executeRaw: vi.fn(async (method: string) => {
      calls.push(method);
      if (method === "designPageHistory") {
        return {
          kind: "ok" as const,
          result: { success: true, changes: [change], redo: [], busy: false, intact: true }
        };
      }
      return { kind: "ok" as const, result: { success: true, modifiedAtMs: 900 } };
    })
  };
  const edits = {
    mode: "editing" as const,
    target: null,
    draftText: "",
    draftRuns: null,
    typing: false,
    previewCss: null as string | null,
    directEdit: vi.fn(async () => ({ css: "h1{margin:0}", modifiedAtMs: 5 })),
    rebase: vi.fn(),
    patchImage: vi.fn(),
    hasDrafts: false,
    dropDrafts: vi.fn()
  };
  const select = {
    selection: {} as never,
    reselect: vi.fn(),
    done: vi.fn()
  };
  const hook = renderHook(
    (props: Partial<Parameters<typeof useDesignRefine>[0]>) =>
      useDesignRefine({
        chatStore: chatStore as never,
        page: { sessionId: "s1", ref: "artifacts/a/a.html", modifiedAt: 1 },
        filesRevision: 0,
        working: false,
        blocked: false,
        select,
        edits,
        linked: false,
        ...props
      }),
    { initialProps: overrides }
  );
  return { hook, calls, edits, select };
}

describe("useDesignRefine", () => {
  it("turns the page's gestures on for Edit with a selection and shows the saved rules of the last one", async () => {
    const { hook, edits } = setup();
    expect(hook.result.current.frameProps.directEdit).toBe(true);
    expect(hook.result.current.frameProps.previewCss).toBeNull();
    act(() =>
      hook.result.current.frameProps.onDirectEdit({
        edit: { kind: "resize", selector: "h1", width: "10px" }
      })
    );
    await waitFor(() => expect(hook.result.current.frameProps.previewCss).toBe("h1{margin:0}"));
    expect(edits.directEdit).toHaveBeenCalled();
    // Edit's own live preview wins while it has one.
    edits.previewCss = "h1{color:red}";
    hook.rerender({});
    expect(hook.result.current.frameProps.previewCss).toBe("h1{color:red}");
  });

  it("keeps the gestures on for a picked text that is not typed into, and off while it is typed", () => {
    const { hook, edits } = setup();
    edits.target = { anchor: {}, text: "Hello", style: {} } as never;
    hook.rerender({});
    expect(hook.result.current.frameProps.directEdit).toBe(true);
    edits.typing = true;
    hook.rerender({});
    expect(hook.result.current.frameProps.directEdit).toBe(false);
  });

  it("undoes with the chord, rebases Edit's baseline on the step's time, and loads the frame again", async () => {
    const { hook, calls, edits } = setup();
    const reload = vi.fn();
    hook.result.current.bindReload(reload);
    await waitFor(() => expect(hook.result.current.history.undo).not.toBeNull());
    fireEvent.keyDown(window, { key: "z", code: "KeyZ", metaKey: true });
    await waitFor(() => expect(calls).toContain("undoDesignPage"));
    await waitFor(() => expect(edits.rebase).toHaveBeenCalledWith(900));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  it("waits while an earlier version or a draft is on screen: no history, no gestures", async () => {
    const { hook } = setup({ blocked: true });
    await waitFor(() => expect(hook.result.current.history.shortcuts.undo).toBe("⌘Z"));
    expect(hook.result.current.history.undo).toBeNull();
    expect(hook.result.current.frameProps.directEdit).toBe(false);
    fireEvent.keyDown(window, { key: "z", code: "KeyZ", metaKey: true });
    expect(hook.result.current.history.applied).toBe(0);
  });

  it("has no chord and no gestures without a page", () => {
    const { hook, calls } = setup({ page: null });
    fireEvent.keyDown(window, { key: "z", code: "KeyZ", metaKey: true });
    expect(hook.result.current.frameProps.directEdit).toBe(false);
    expect(calls).toEqual([]);
  });
});
