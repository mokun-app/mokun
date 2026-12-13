// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useDesignDeckNotes } from "./use-design-deck-notes.js";

const answer = {
  success: true,
  slides: [
    { index: 0, title: "Welcome", notes: "Say hello.", id: "welcome", hash: "h1" },
    { index: 1, title: "Roadmap", notes: "", id: "roadmap", hash: "h2" }
  ]
};

describe("useDesignDeckNotes", () => {
  it("reads the notes of the shown page while the presenter view is up, and not before", async () => {
    const executeRaw = vi.fn(async () => ({ kind: "ok" as const, result: answer }));
    const page = { sessionId: "s1", ref: "artifacts/deck/deck.html", modifiedAt: 1 };
    const chatStore = { executeRaw } as never;
    const view = renderHook(
      (props: { active: boolean }) => useDesignDeckNotes({ chatStore, page, active: props.active }),
      { initialProps: { active: false } }
    );
    expect(executeRaw).not.toHaveBeenCalled();
    view.rerender({ active: true });
    await waitFor(() => expect(view.result.current).toHaveLength(2));
    expect(executeRaw).toHaveBeenCalledWith("getDesignDeckNotes", {
      sessionId: "s1",
      path: "artifacts/deck/deck.html"
    });
    expect(view.result.current[0]).toEqual({
      index: 0,
      title: "Welcome",
      notes: "Say hello.",
      id: "welcome",
      hash: "h1",
      selector: ""
    });
    view.rerender({ active: false });
    expect(view.result.current).toEqual([]);
  });

  it("keeps the slide with the same id when a refreshed list moves it, else the index", async () => {
    const entry = (index: number, id: string) => ({ index, title: id, notes: "", id });
    const lists = [
      [entry(0, "intro"), entry(1, "plan"), entry(2, "ask")],
      [entry(0, "intro"), entry(1, "agenda"), entry(2, "plan"), entry(3, "ask")],
      [entry(0, "intro"), entry(1, "agenda"), entry(2, "ask")],
      [entry(0, ""), entry(1, ""), entry(2, "")]
    ];
    let call = 0;
    const executeRaw = vi.fn(async () => ({
      kind: "ok" as const,
      result: { success: true, slides: lists[call++] }
    }));
    const deckGo = vi.fn();
    const chatStore = { executeRaw } as never;
    const view = renderHook(
      (props: { modifiedAt: number; index: number }) =>
        useDesignDeckNotes({
          chatStore,
          page: { sessionId: "s1", ref: "artifacts/deck/deck.html", modifiedAt: props.modifiedAt },
          active: true,
          deck: { index: props.index, total: 3 },
          deckGo
        }),
      { initialProps: { modifiedAt: 1, index: 1 } }
    );
    await waitFor(() => expect(view.result.current).toHaveLength(3));
    expect(deckGo).not.toHaveBeenCalled();

    // The page changed: a slide came in front of "plan"; the reloaded page reports index 1 again.
    view.rerender({ modifiedAt: 2, index: 1 });
    await waitFor(() => expect(deckGo).toHaveBeenCalledWith({ command: "goto", index: 2 }));
    view.rerender({ modifiedAt: 2, index: 2 });

    // "plan" is gone: no command, the index stays.
    deckGo.mockClear();
    view.rerender({ modifiedAt: 3, index: 2 });
    await waitFor(() => expect(view.result.current).toHaveLength(3));
    expect(deckGo).not.toHaveBeenCalled();

    // No ids: by index.
    view.rerender({ modifiedAt: 4, index: 2 });
    await waitFor(() => expect(executeRaw).toHaveBeenCalledTimes(4));
    await waitFor(() => expect(view.result.current).toHaveLength(3));
    expect(deckGo).not.toHaveBeenCalled();
  });

  it("drops the answer for a page that was left, and presents without notes after a failure", async () => {
    let land: (value: unknown) => void = () => undefined;
    const executeRaw = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            land = resolve;
          })
      )
      .mockResolvedValueOnce({ kind: "transportError", message: "offline" });
    const chatStore = { executeRaw } as never;
    const view = renderHook(
      (props: { ref: string }) =>
        useDesignDeckNotes({
          chatStore,
          page: { sessionId: "s1", ref: props.ref },
          active: true
        }),
      { initialProps: { ref: "artifacts/a/a.html" } }
    );
    view.rerender({ ref: "artifacts/b/b.html" });
    await waitFor(() => expect(executeRaw).toHaveBeenCalledTimes(2));
    land({ kind: "ok", result: answer });
    await Promise.resolve();
    expect(view.result.current).toEqual([]);
  });
});
