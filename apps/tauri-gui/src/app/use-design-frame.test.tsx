// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import type { DesignPreviewHostMessage } from "@mokun/runtime/design-preview-agent";
import { describe, expect, it, vi } from "vitest";
import { DESIGN_FRAME_READY_TIMEOUT_MS } from "../domain/design-frame-url.js";
import { createFrameWrites } from "../domain/design-frame-writes.js";
import { useDesignFrame, type DesignFrameInput } from "./use-design-frame.js";

const BASE = `mokun-design://localhost/${"b".repeat(32)}/`;
const TOKEN_URL = `${BASE}artifacts/a/index.html`;

function setup(overrides: Partial<DesignFrameInput> = {}) {
  const port = {
    stage: vi.fn(async () => TOKEN_URL),
    release: vi.fn(async () => undefined)
  };
  const handlers = {
    onPicked: vi.fn(),
    onPickRefused: vi.fn(),
    onEscape: vi.fn(),
    onZoomKey: vi.fn(),
    onHistoryKey: vi.fn(),
    onPageKey: vi.fn(),
    onFollow: vi.fn()
  };
  const initial: DesignFrameInput = {
    port,
    connectionId: "c1",
    page: { sessionId: "s1", ref: "artifacts/a/index.html", modifiedAt: 1 },
    version: null,
    mode: "none",
    markers: [],
    selection: null,
    previewCss: null,
    previewAttributes: null,
    draft: null,
    ...handlers,
    ...overrides
  };
  const hook = renderHook((props: DesignFrameInput) => useDesignFrame(props), {
    initialProps: initial
  });
  const posted: DesignPreviewHostMessage[] = [];
  act(() => hook.result.current.onPoster((message) => posted.push(message)));
  return { hook, port, handlers, initial, posted };
}

/** The agent's `ready` for the document at `url` (the frame's src, or a link target). */
const readyAt = (url: string) => ({
  type: "ready" as const,
  url,
  title: "Page",
  scroll: { x: 0, y: 0 },
  viewport: { width: 800, height: 600 }
});
const ready = readyAt(`${TOKEN_URL}?r=0`);

describe("useDesignFrame", () => {
  it("stages the shown page in Rust and frames its URL", async () => {
    const { hook, port } = setup();
    await waitFor(() => expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=0`));
    expect(port.stage).toHaveBeenCalledWith("c1", "s1", "artifacts/a/index.html");
  });

  it("keeps the frame on the page it shows while the next one is staged, and clears it when staging fails", async () => {
    const { hook, port, initial } = setup();
    await waitFor(() => expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=0`));
    let release: (url: string) => void = () => undefined;
    port.stage.mockImplementationOnce(() => new Promise<string>((resolve) => (release = resolve)));
    hook.rerender({ ...initial, page: { sessionId: "s1", ref: "artifacts/b/index.html" } });
    await waitFor(() => expect(port.stage).toHaveBeenCalledTimes(2));
    expect(hook.result.current.src, "no blank frame while staging").toBe(`${TOKEN_URL}?r=0`);
    await act(async () => release(`${BASE}artifacts/b/index.html`));
    expect(hook.result.current.src).toContain("artifacts/b/index.html");

    port.stage.mockRejectedValueOnce(new Error("no connection"));
    hook.rerender({ ...initial, page: { sessionId: "s1", ref: "artifacts/c/index.html" } });
    await waitFor(() => expect(hook.result.current.src).toBeNull());
    expect(hook.result.current.error).toBe("no connection");
  });

  it("has no frame without a desktop bridge", () => {
    const { hook } = setup({ port: undefined });
    expect(hook.result.current.src).toBeNull();
  });

  it("tells a loaded page its mode, pins, selection and live styles — again after every load", async () => {
    const markers = [{ n: 1, selector: "h1", label: "Heading" }];
    const { hook, initial, posted } = setup();
    await waitFor(() => expect(hook.result.current.src).not.toBeNull());
    hook.rerender({ ...initial, mode: "edit", markers, selection: "h1", previewCss: "h1{}" });
    expect(posted).toEqual(
      expect.arrayContaining([
        { type: "setMode", mode: "edit" },
        { type: "setMarkers", markers },
        { type: "setSelection", selector: "h1" },
        { type: "setPreviewStyles", css: "h1{}" }
      ])
    );
    posted.length = 0;
    act(() => hook.result.current.onAgentMessage(ready));
    expect(posted).toEqual([
      { type: "setMode", mode: "edit" },
      { type: "setMarkers", markers },
      { type: "setSelection", selector: "h1" },
      { type: "setPreviewStyles", css: "h1{}" },
      { type: "setPreviewAttributes", attributes: null },
      { type: "setTextEditing", selector: null },
      { type: "setDirectEdit", enabled: false }
    ]);
  });

  it("switches the page's gestures on while Edit has a selection, again after a load, and hands each gesture on", async () => {
    const onDirectEdit = vi.fn();
    const { hook, initial, posted } = setup({ onDirectEdit });
    await waitFor(() => expect(hook.result.current.src).not.toBeNull());
    posted.length = 0;
    hook.rerender({ ...initial, onDirectEdit, directEdit: true });
    expect(posted).toEqual([{ type: "setDirectEdit", enabled: true }]);

    // A reloaded page forgot it.
    posted.length = 0;
    act(() => hook.result.current.onAgentMessage(ready));
    expect(posted.at(-1)).toEqual({ type: "setDirectEdit", enabled: true });

    const edit = {
      kind: "reorder" as const,
      selector: "#cta",
      relativeTo: "#hero",
      position: "after" as const
    };
    act(() =>
      hook.result.current.onAgentMessage({
        type: "directEdit",
        edit,
        selection: ["#cta:nth-child(2)"]
      })
    );
    expect(onDirectEdit).toHaveBeenCalledWith({ edit, selection: ["#cta:nth-child(2)"] });

    posted.length = 0;
    hook.rerender({ ...initial, onDirectEdit, directEdit: false });
    expect(posted).toEqual([{ type: "setDirectEdit", enabled: false }]);
  });

  it("lets the user type into the picked text in the page, hears each change, and ends it", async () => {
    const onTextEdited = vi.fn();
    const { hook, initial, posted } = setup({ onTextEdited });
    await waitFor(() => expect(hook.result.current.src).not.toBeNull());
    posted.length = 0;
    hook.rerender({ ...initial, textEditing: { selector: "h1", text: "Ship faster" } });
    expect(posted).toEqual([{ type: "setTextEditing", selector: "h1", text: "Ship faster" }]);

    act(() =>
      hook.result.current.onAgentMessage({ type: "textEdited", selector: "h1", text: "Ship" })
    );
    expect(onTextEdited).toHaveBeenCalledWith("h1", "Ship", undefined);

    posted.length = 0;
    hook.rerender({ ...initial, textEditing: null });
    expect(posted).toEqual([{ type: "setTextEditing", selector: null }]);
  });

  it("types into the runs of inline markup and hears them back", async () => {
    const onTextEdited = vi.fn();
    const { hook, initial, posted } = setup({ onTextEdited });
    await waitFor(() => expect(hook.result.current.src).not.toBeNull());
    posted.length = 0;
    hook.rerender({ ...initial, textEditing: { selector: "h1", runs: ["Ship ", "fast"] } });
    expect(posted).toEqual([{ type: "setTextEditing", selector: "h1", runs: ["Ship ", "fast"] }]);
    act(() =>
      hook.result.current.onAgentMessage({
        type: "textEdited",
        selector: "h1",
        text: "Ship faster",
        runs: ["Ship ", "faster"]
      })
    );
    expect(onTextEdited).toHaveBeenCalledWith("h1", "Ship faster", ["Ship ", "faster"]);
  });

  it("asks for the sticky Edit mode, and hears a click on the empty page", async () => {
    const onDeselected = vi.fn();
    const { hook, initial, posted } = setup({ onDeselected });
    await waitFor(() => expect(hook.result.current.src).not.toBeNull());
    posted.length = 0;
    hook.rerender({ ...initial, mode: "edit", sticky: true });
    expect(posted).toContainEqual({ type: "setMode", mode: "edit", sticky: true });
    posted.length = 0;
    hook.rerender({ ...initial, mode: "edit", sticky: false });
    expect(posted).toContainEqual({ type: "setMode", mode: "edit" });
    act(() => hook.result.current.onAgentMessage({ type: "deselected" }));
    expect(onDeselected).toHaveBeenCalledOnce();
  });

  it("brings a reloaded deck back to the slide the reader was on, and another page to its start", async () => {
    const { hook, initial, posted } = setup();
    await waitFor(() => expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=0`));
    act(() => hook.result.current.onAgentMessage({ type: "deck", index: 3, total: 9 }));
    hook.rerender({ ...initial, page: { ...initial.page!, modifiedAt: 2 } });
    posted.length = 0;
    act(() => hook.result.current.onAgentMessage(readyAt(`${TOKEN_URL}?r=1`)));
    expect(posted.at(-1)).toEqual({ type: "deckGo", command: "goto", index: 3 });

    hook.rerender({
      ...initial,
      page: { sessionId: "s1", ref: "artifacts/b/index.html", modifiedAt: 1 }
    });
    posted.length = 0;
    act(() => hook.result.current.onAgentMessage(readyAt(`${TOKEN_URL}?r=2`)));
    expect(posted.some((message) => message.type === "deckGo")).toBe(false);
  });

  it("comes back to the slide asked for while the page loaded again", async () => {
    const { hook, initial, posted } = setup();
    await waitFor(() => expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=0`));
    act(() => hook.result.current.onAgentMessage({ type: "deck", index: 2, total: 3 }));
    hook.rerender({ ...initial, page: { ...initial.page!, modifiedAt: 2 } });
    act(() => hook.result.current.deckGo({ command: "goto", index: 1 }));
    posted.length = 0;
    act(() => hook.result.current.onAgentMessage(readyAt(`${TOKEN_URL}?r=1`)));
    expect(posted.filter((message) => message.type === "deckGo")).toEqual([
      { type: "deckGo", command: "goto", index: 1 }
    ]);
  });

  it("follows a motion page's film, drops it with the load, and moves it by command", async () => {
    const { hook, initial, posted } = setup();
    await waitFor(() => expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=0`));
    expect(hook.result.current.motion).toBeNull();
    act(() => hook.result.current.onAgentMessage(ready));
    const film = {
      type: "motion" as const,
      duration: 12,
      scenes: [{ id: "hook", at: 0 }],
      time: 1,
      playing: true
    };
    act(() => hook.result.current.onAgentMessage(film));
    expect(hook.result.current.motion).toEqual({
      duration: 12,
      scenes: [{ id: "hook", at: 0 }],
      time: 1,
      playing: true
    });

    posted.length = 0;
    act(() => hook.result.current.motionGo({ command: "pause" }));
    act(() => hook.result.current.motionGo({ command: "play" }));
    expect(posted).toEqual([
      { type: "motionGo", command: "pause" },
      { type: "motionGo", command: "play" }
    ]);

    // Another page: no film until its own agent reports one.
    hook.rerender({
      ...initial,
      page: { sessionId: "s1", ref: "artifacts/b/index.html", modifiedAt: 1 }
    });
    expect(hook.result.current.motion).toBeNull();
  });

  it("sends only the last seek of a frame, and a play or pause after the seek it follows", async () => {
    const { hook, posted } = setup();
    await waitFor(() => expect(hook.result.current.src).not.toBeNull());
    posted.length = 0;
    act(() => {
      hook.result.current.motionGo({ command: "seek", time: 1 });
      hook.result.current.motionGo({ command: "seek", time: 2 });
      hook.result.current.motionGo({ command: "seek", time: 3 });
    });
    await waitFor(() => expect(posted).toEqual([{ type: "motionGo", command: "seek", time: 3 }]));

    posted.length = 0;
    act(() => {
      hook.result.current.motionGo({ command: "seek", time: 4 });
      hook.result.current.motionGo({ command: "play" });
    });
    expect(posted).toEqual([
      { type: "motionGo", command: "seek", time: 4 },
      { type: "motionGo", command: "play" }
    ]);
  });

  it("forgets the film when the document is replaced by a link inside the page", async () => {
    const { hook } = setup();
    await waitFor(() => expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=0`));
    act(() => hook.result.current.onAgentMessage(ready));
    act(() =>
      hook.result.current.onAgentMessage({
        type: "motion",
        duration: 5,
        scenes: [],
        time: 0,
        playing: false
      })
    );
    expect(hook.result.current.motion?.duration).toBe(5);
    act(() => hook.result.current.onAgentMessage(readyAt(`${BASE}artifacts/a/other.html`)));
    expect(hook.result.current.motion).toBeNull();
  });

  it("sends the unsaved attribute tweaks, and clears them when they go", async () => {
    const { hook, initial, posted } = setup();
    await waitFor(() => expect(hook.result.current.src).not.toBeNull());
    posted.length = 0;
    hook.rerender({
      ...initial,
      previewAttributes: { "data-hero": "centered", "data-motion": null }
    });
    expect(posted).toEqual([
      {
        type: "setPreviewAttributes",
        attributes: { "data-hero": "centered", "data-motion": null }
      }
    ]);
    posted.length = 0;
    hook.rerender({ ...initial, previewAttributes: null });
    expect(posted).toEqual([{ type: "setPreviewAttributes", attributes: null }]);
  });

  it("hands an Edit pick the page refused to the host", async () => {
    const { hook, handlers } = setup();
    await waitFor(() => expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=0`));
    act(() =>
      hook.result.current.onAgentMessage({ type: "pickRefused", purpose: "edit", reason: "frame" })
    );
    expect(handlers.onPickRefused).toHaveBeenCalledWith("frame");
    expect(handlers.onPicked).not.toHaveBeenCalled();
  });

  it("reports a deck page's shown slide, drives it, and forgets it on the next load", async () => {
    const { hook, initial, posted } = setup();
    await waitFor(() => expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=0`));
    expect(hook.result.current.deck).toBeNull();
    act(() => hook.result.current.onAgentMessage({ type: "deck", index: 2, total: 9 }));
    expect(hook.result.current.deck).toEqual({ index: 2, total: 9 });
    posted.length = 0;
    act(() => hook.result.current.deckGo({ command: "goto", index: 4 }));
    act(() => hook.result.current.deckGo({ command: "next" }));
    expect(posted).toEqual([
      { type: "deckGo", command: "goto", index: 4 },
      { type: "deckGo", command: "next" }
    ]);
    hook.rerender({ ...initial, page: { ...initial.page!, modifiedAt: 2 } });
    expect(hook.result.current.deck).toBeNull();
  });

  it("reloads a changed file or another version and restores the scroll once the page is ready", async () => {
    const { hook, initial, posted } = setup();
    await waitFor(() => expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=0`));
    act(() => hook.result.current.onAgentMessage({ type: "scroll", x: 0, y: 420 }));
    hook.rerender({ ...initial, page: { ...initial.page!, modifiedAt: 2 } });
    expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=1`);
    posted.length = 0;
    act(() => hook.result.current.onAgentMessage(ready));
    expect(posted, "the previous load's document is gone").toEqual([]);
    act(() => hook.result.current.onAgentMessage(readyAt(`${TOKEN_URL}?r=1`)));
    expect(posted.at(-1)).toEqual({ type: "scrollTo", x: 0, y: 420 });

    hook.rerender({ ...initial, page: { ...initial.page!, modifiedAt: 2 }, version: "run-7" });
    expect(hook.result.current.src).toBe(`${TOKEN_URL}?version=run-7&r=2`);
  });

  it("starts another page at the top and releases the previous one", async () => {
    const { hook, initial, port, posted } = setup();
    await waitFor(() => expect(hook.result.current.src).not.toBeNull());
    act(() => hook.result.current.onAgentMessage({ type: "scroll", x: 0, y: 300 }));
    hook.rerender({
      ...initial,
      page: { sessionId: "s1", ref: "artifacts/a/b.html", modifiedAt: 1 }
    });
    await waitFor(() => expect(port.stage).toHaveBeenCalledTimes(2));
    expect(port.release).toHaveBeenCalledWith(TOKEN_URL);
    await waitFor(() => expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=1`));
    posted.length = 0;
    act(() => hook.result.current.onAgentMessage(readyAt(`${TOKEN_URL}?r=1`)));
    expect(posted.some((message) => message.type === "scrollTo")).toBe(false);
  });

  it("follows a link to another page of the folder without navigating again", async () => {
    const { hook, initial, port, handlers, posted } = setup({ mode: "edit" });
    await waitFor(() => expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=0`));
    act(() => hook.result.current.onAgentMessage({ type: "scroll", x: 0, y: 300 }));
    posted.length = 0;
    act(() => hook.result.current.onAgentMessage(readyAt(`${BASE}artifacts/a/b%20c.html#top`)));
    expect(handlers.onFollow).toHaveBeenCalledWith("artifacts/a/b c.html");
    expect(posted).toContainEqual({ type: "setMode", mode: "edit" });
    expect(posted.some((message) => message.type === "scrollTo")).toBe(false);
    // The host adopts it: the frame is already there — no staging, no new src.
    hook.rerender({
      ...initial,
      mode: "edit",
      page: { sessionId: "s1", ref: "artifacts/a/b c.html" }
    });
    expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=0`);
    expect(port.stage).toHaveBeenCalledOnce();
    // The same document again is no new link.
    act(() => hook.result.current.onAgentMessage(readyAt(`${BASE}artifacts/a/b%20c.html`)));
    expect(handlers.onFollow).toHaveBeenCalledOnce();
    // Reloading shows the followed file: it is staged as the opened page.
    act(() => hook.result.current.reload());
    await waitFor(() => expect(port.stage).toHaveBeenCalledTimes(2));
    expect(port.stage).toHaveBeenLastCalledWith("c1", "s1", "artifacts/a/b c.html");
  });

  it("ends an earlier version when a link shows the current file, without a reload", async () => {
    const { hook, initial, handlers } = setup({ version: "run-7" });
    await waitFor(() => expect(hook.result.current.src).toBe(`${TOKEN_URL}?version=run-7&r=0`));
    act(() => hook.result.current.onAgentMessage(readyAt(`${TOKEN_URL}?version=run-7&r=0`)));
    expect(handlers.onFollow).not.toHaveBeenCalled();
    // A link back to the page itself: no version, no load number.
    act(() => hook.result.current.onAgentMessage(readyAt(TOKEN_URL)));
    expect(handlers.onFollow).toHaveBeenCalledWith("artifacts/a/index.html");
    hook.rerender({ ...initial, version: null });
    expect(hook.result.current.src).toBe(`${TOKEN_URL}?version=run-7&r=0`);
  });

  it("ignores a ready outside the staged folder's token", async () => {
    const { hook, handlers } = setup();
    await waitFor(() => expect(hook.result.current.src).not.toBeNull());
    for (const url of [
      `mokun-design://localhost/${"c".repeat(32)}/artifacts/a/x.html`,
      `${BASE}artifacts/a/.mokun/x.html`,
      "https://example.com/"
    ]) {
      act(() => hook.result.current.onAgentMessage(readyAt(url)));
    }
    expect(handlers.onFollow).not.toHaveBeenCalled();
  });

  it("takes a followed page only from the staged page's own folder, and only a page", async () => {
    const { hook, handlers } = setup();
    await waitFor(() => expect(hook.result.current.src).not.toBeNull());
    // A page script can post any ready it likes: these name files the token never serves.
    for (const url of [
      `${BASE}library/x.html`,
      `${BASE}artifacts/other/index.html`,
      `${BASE}artifacts/a/app.js`,
      `${BASE}artifacts/ab/x.html`
    ]) {
      act(() => hook.result.current.onAgentMessage(readyAt(url)));
    }
    expect(handlers.onFollow).not.toHaveBeenCalled();
    act(() => hook.result.current.onAgentMessage(readyAt(`${BASE}artifacts/a/two.html`)));
    expect(handlers.onFollow).toHaveBeenCalledWith("artifacts/a/two.html");
  });

  it("stages the page again on a reload, since its token may have been dropped", async () => {
    const { hook, port } = setup();
    await waitFor(() => expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=0`));
    act(() => hook.result.current.reload());
    await waitFor(() => expect(port.stage).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=1`));
    expect(port.release).toHaveBeenCalledWith(TOKEN_URL);
  });

  it("ends in an error when the page never says ready, and a reload clears it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { hook } = setup();
      await waitFor(() => expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=0`));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(DESIGN_FRAME_READY_TIMEOUT_MS + 1);
      });
      expect(hook.result.current.error).toMatch(/did not respond/);
      act(() => hook.result.current.reload());
      await waitFor(() => expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=1`));
      expect(hook.result.current.error).toBeNull();
      act(() => hook.result.current.onAgentMessage(readyAt(`${TOKEN_URL}?r=1`)));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(DESIGN_FRAME_READY_TIMEOUT_MS + 1);
      });
      expect(hook.result.current.error, "a page that answered is not timed out").toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("routes picks, Escape, zoom keys and the selection box", async () => {
    const { hook, initial, handlers } = setup();
    hook.rerender({ ...initial, selection: "h1" });
    const picked = {
      type: "picked" as const,
      purpose: "edit" as const,
      element: { tag: "h1", text: "Heading" } as never,
      selector: "h1",
      label: "h1 · Heading"
    };
    act(() => hook.result.current.onAgentMessage(picked));
    act(() => hook.result.current.onAgentMessage({ type: "escape" }));
    act(() => hook.result.current.onAgentMessage({ type: "zoomKey", key: "in" }));
    act(() => hook.result.current.onAgentMessage({ type: "historyKey", direction: "redo" }));
    expect(
      handlers.onPicked,
      "named by what it shows, not the agent's tag label"
    ).toHaveBeenCalledWith({
      ...picked,
      label: "Heading"
    });
    expect(handlers.onEscape).toHaveBeenCalledOnce();
    expect(handlers.onZoomKey).toHaveBeenCalledWith("in");
    expect(handlers.onHistoryKey).toHaveBeenCalledWith("redo");
    act(() => hook.result.current.onAgentMessage({ type: "pageKey", key: "c" }));
    expect(handlers.onPageKey).toHaveBeenCalledWith("c");
    const rect = { x: 1, y: 2, width: 3, height: 4 };
    act(() =>
      hook.result.current.onAgentMessage({
        type: "selectionRect",
        rect,
        viewport: { width: 800, height: 600 }
      })
    );
    expect(hook.result.current.selectionRect?.rect).toEqual(rect);
    hook.rerender({ ...initial, selection: null });
    expect(hook.result.current.selectionRect).toBeNull();
  });

  describe("a collected selection", () => {
    const viewport = { width: 800, height: 600 };
    const pick = {
      type: "picked" as const,
      purpose: "edit" as const,
      element: { tag: "h1", text: "Heading" } as never,
      selector: "h1",
      label: "Heading"
    };

    it("sets mode and selection again when the epoch changes, and says when the selection emptied", async () => {
      const onSelectionEmptied = vi.fn();
      const { hook, initial, posted, handlers } = setup({ mode: "edit", onSelectionEmptied });
      await waitFor(() => expect(hook.result.current.src).not.toBeNull());
      posted.length = 0;
      hook.rerender({ ...initial, mode: "edit", syncEpoch: 1, onSelectionEmptied });
      expect(posted).toEqual([
        { type: "setMode", mode: "edit" },
        { type: "setSelection", selector: null }
      ]);
      act(() =>
        hook.result.current.onAgentMessage({ type: "selectionRect", rect: null, viewport })
      );
      expect(onSelectionEmptied).toHaveBeenCalledOnce();
      act(() => hook.result.current.onAgentMessage({ ...pick, collecting: true }));
      expect(handlers.onPicked).toHaveBeenLastCalledWith({ ...pick, collecting: true });
    });

    it("keeps the box the agent reports for a collection that has no selected element of the host", async () => {
      const rect = { x: 10, y: 20, width: 30, height: 40 };
      const { hook, initial } = setup({ mode: "edit" });
      act(() => hook.result.current.onAgentMessage({ type: "selectionRect", rect, viewport }));
      expect(hook.result.current.selectionRect, "no collection: nothing to follow").toBeNull();
      hook.rerender({ ...initial, mode: "edit", collecting: true });
      act(() => hook.result.current.onAgentMessage({ type: "selectionRect", rect, viewport }));
      expect(hook.result.current.selectionRect).toEqual({ rect, viewport });
      hook.rerender({ ...initial, mode: "edit", collecting: false });
      expect(hook.result.current.selectionRect, "the collection ended").toBeNull();
    });
  });

  describe("draft", () => {
    const DRAFT_URL = `${BASE}artifacts/new/new.html`;
    const draft = (revision: number) => ({
      sessionId: "s1",
      ref: "artifacts/new/new.html",
      revision
    });

    it("shows the page being written, one URL per revision, and the page itself once it ends", async () => {
      vi.useFakeTimers();
      try {
        const { hook, initial, port, posted } = setup({ port: undefined });
        const staged = {
          stage: vi.fn(async (_c: string, _s: string, ref: string) =>
            ref === "artifacts/new/new.html" ? DRAFT_URL : TOKEN_URL
          ),
          release: vi.fn(async () => undefined)
        };
        void port;
        hook.rerender({ ...initial, port: staged, draft: draft(1) });
        await act(async () => {
          await vi.advanceTimersByTimeAsync(0);
        });
        expect(staged.stage).toHaveBeenCalledWith("c1", "s1", "artifacts/new/new.html");
        expect(hook.result.current.src).toBe(`${DRAFT_URL}?draft=1&rev=1&r=0`);

        // A revision right after the first load waits for the minimum gap.
        hook.rerender({ ...initial, port: staged, draft: draft(2) });
        expect(hook.result.current.src).toBe(`${DRAFT_URL}?draft=1&rev=1&r=0`);
        await act(async () => {
          await vi.advanceTimersByTimeAsync(800);
        });
        expect(hook.result.current.src).toBe(`${DRAFT_URL}?draft=1&rev=2&r=1`);
        expect(staged.stage).toHaveBeenCalledTimes(1);
        // The scroll of the viewer survives the reload.
        act(() => hook.result.current.onAgentMessage({ type: "scroll", x: 0, y: 640 }));
        hook.rerender({ ...initial, port: staged, draft: draft(3) });
        await act(async () => {
          await vi.advanceTimersByTimeAsync(800);
        });
        posted.length = 0;
        act(() => hook.result.current.onAgentMessage(readyAt(`${DRAFT_URL}?draft=1&rev=3&r=2`)));
        expect(posted.at(-1)).toEqual({ type: "scrollTo", x: 0, y: 640 });

        // The write settled: the page itself loads again, its token restaged.
        hook.rerender({ ...initial, port: staged, draft: null });
        await act(async () => {
          await vi.advanceTimersByTimeAsync(0);
        });
        expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=3`);
      } finally {
        vi.useRealTimers();
      }
    });

    it("ignores a link that moved the frame while drafting", async () => {
      const { hook, handlers } = setup({ draft: draft(1) });
      await waitFor(() => expect(hook.result.current.src).toContain("draft=1"));
      act(() => hook.result.current.onAgentMessage(readyAt(`${BASE}artifacts/a/other.html#top`)));
      expect(handlers.onFollow).not.toHaveBeenCalled();
    });
  });

  it("tells the owner when the opened page is up, with when its load was handed to the frame", async () => {
    const onPainted = vi.fn();
    const before = performance.now();
    const { hook } = setup({ onPainted });
    await waitFor(() => expect(hook.result.current.src).not.toBeNull());
    act(() => hook.result.current.onAgentMessage(ready));
    expect(onPainted).toHaveBeenCalledTimes(1);
    const [paint] = onPainted.mock.calls[0] as [{ openedAt: number; scope: string }];
    expect(paint.scope).toBe("s1/artifacts/a/index.html");
    expect(paint.openedAt).toBeGreaterThanOrEqual(before);
    expect(paint.openedAt).toBeLessThanOrEqual(performance.now());
  });

  it("does not call it for the page of another load or for a link's target", async () => {
    const onPainted = vi.fn();
    const { hook } = setup({ onPainted });
    await waitFor(() => expect(hook.result.current.src).not.toBeNull());
    act(() => hook.result.current.onAgentMessage(readyAt(`${TOKEN_URL}?r=9`)));
    act(() => hook.result.current.onAgentMessage(readyAt(`${BASE}artifacts/a/next.html`)));
    expect(onPainted).not.toHaveBeenCalled();
  });

  it("does not load the page again for a write of our own it already shows, and shows its rules", async () => {
    const writes = createFrameWrites();
    const { hook, port, initial, posted } = setup({ writes });
    await waitFor(() => expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=0`));
    act(() => hook.result.current.onAgentMessage(ready));
    writes.note("s1/artifacts/a/index.html", {
      based: 1,
      result: 2,
      css: "h1{color:red}",
      drawn: true
    });
    posted.length = 0;
    hook.rerender({
      ...initial,
      previewCss: null,
      page: { ...initial.page!, modifiedAt: 2 }
    });
    act(() => hook.result.current.onAgentMessage(ready));
    expect(port.stage).toHaveBeenCalledTimes(1);
    expect(posted).toContainEqual({ type: "setPreviewStyles", css: "h1{color:red}" });
  });

  it("still loads another writer's change on top of which ours was made", async () => {
    const writes = createFrameWrites();
    const { hook, initial } = setup({ writes });
    await waitFor(() => expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=0`));
    act(() => hook.result.current.onAgentMessage(ready));
    writes.note("s1/artifacts/a/index.html", { based: 5, result: 6, css: null, drawn: true });
    hook.rerender({ ...initial, page: { ...initial.page!, modifiedAt: 6 } });
    await waitFor(() => expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=1`));
  });

  it("holds another writer's change while the user types in the page, and loads it afterwards", async () => {
    const { hook, initial } = setup();
    await waitFor(() => expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=0`));
    act(() => hook.result.current.onAgentMessage(ready));
    const typing = { ...initial, textEditing: { selector: "h1", text: "Ship" } };
    hook.rerender(typing);
    act(() => hook.result.current.onAgentMessage({ type: "textTyping", selector: "h1" }));
    hook.rerender({ ...typing, page: { ...initial.page!, modifiedAt: 2 } });
    await act(async () => undefined);
    expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=0`);
    hook.rerender({ ...initial, textEditing: null, page: { ...initial.page!, modifiedAt: 2 } });
    await waitFor(() => expect(hook.result.current.src).toBe(`${TOKEN_URL}?r=1`));
  });
});
