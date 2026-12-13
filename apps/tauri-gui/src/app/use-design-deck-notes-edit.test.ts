// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DesignDeckSlide } from "../domain/design-presenter.js";
import { NOTES_SAVE_DELAY_MS, useDesignDeckNotesEdit } from "./use-design-deck-notes-edit.js";

const slide = (index: number, notes: string): DesignDeckSlide => ({
  index,
  title: `Slide ${index}`,
  notes,
  id: `s${index}`,
  hash: "",
  selector: ""
});
const SLIDES = [slide(0, "Say hello."), slide(1, "")];

function setup(answer: (call: number) => unknown) {
  let call = 0;
  const executeRaw = vi.fn(async () => ({ kind: "ok" as const, result: answer(call++) }));
  const chatStore = { executeRaw } as never;
  const view = renderHook(
    (props: {
      current: number | null;
      modifiedAt: number;
      active?: boolean;
      readOnly?: boolean;
      slides?: DesignDeckSlide[];
    }) =>
      useDesignDeckNotesEdit({
        chatStore,
        page: { sessionId: "s1", ref: "deck.html", modifiedAt: props.modifiedAt },
        slides: props.slides ?? SLIDES,
        current: props.current,
        active: props.active ?? true,
        readOnly: props.readOnly ?? false
      }),
    {
      initialProps: { current: 0 as number | null, modifiedAt: 10 } as {
        current: number | null;
        modifiedAt: number;
        active?: boolean;
        readOnly?: boolean;
        slides?: DesignDeckSlide[];
      }
    }
  );
  return { executeRaw, view };
}

const settle = () => act(async () => void (await Promise.resolve()));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("useDesignDeckNotesEdit", () => {
  it("shows the listed notes of the shown slide", () => {
    const { view } = setup(() => ({ success: true }));
    expect(view.result.current.text).toBe("Say hello.");
    view.rerender({ current: 1, modifiedAt: 10 });
    expect(view.result.current.text).toBe("");
    view.rerender({ current: null, modifiedAt: 10 });
    expect(view.result.current.slide).toBeNull();
  });

  it("saves once typing stops, against the page state last seen", async () => {
    const { executeRaw, view } = setup(() => ({ success: true, modifiedAtMs: 20 }));
    act(() => view.result.current.onChange("Say hello"));
    act(() => view.result.current.onChange("Say hello, all."));
    expect(view.result.current.text).toBe("Say hello, all.");
    expect(executeRaw).not.toHaveBeenCalled();
    await act(async () => void vi.advanceTimersByTime(NOTES_SAVE_DELAY_MS));
    await settle();
    expect(executeRaw).toHaveBeenCalledTimes(1);
    expect(executeRaw).toHaveBeenCalledWith(
      "editDesignPage",
      {
        ref: "deck.html",
        edit: { kind: "notes", slide: 0, notes: "Say hello, all." },
        expectedModifiedAtMs: 10
      },
      { sessionId: "s1" }
    );
    // The list has not caught up yet: the saved text stays on screen, and the next write names the new state.
    expect(view.result.current.text).toBe("Say hello, all.");
    act(() => view.result.current.onChange("Again"));
    await act(async () => void vi.advanceTimersByTime(NOTES_SAVE_DELAY_MS));
    await settle();
    expect(executeRaw).toHaveBeenLastCalledWith(
      "editDesignPage",
      expect.objectContaining({ expectedModifiedAtMs: 20 }),
      { sessionId: "s1" }
    );
  });

  it("skips a write when the text equals what is listed", async () => {
    const { executeRaw, view } = setup(() => ({ success: true }));
    act(() => view.result.current.onChange("Say hello. "));
    act(() => view.result.current.onChange("Say hello."));
    await act(async () => void vi.advanceTimersByTime(NOTES_SAVE_DELAY_MS * 2));
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("saves at once when the slide changes, and when the pane hides", async () => {
    const { executeRaw, view } = setup(() => ({ success: true, modifiedAtMs: 20 }));
    act(() => view.result.current.onChange("First"));
    view.rerender({ current: 1, modifiedAt: 10 });
    await settle();
    expect(executeRaw).toHaveBeenCalledTimes(1);
    expect(executeRaw).toHaveBeenLastCalledWith(
      "editDesignPage",
      expect.objectContaining({ edit: { kind: "notes", slide: 0, notes: "First" } }),
      { sessionId: "s1" }
    );
    act(() => view.result.current.onChange("Second"));
    view.rerender({ current: 1, modifiedAt: 10, active: false });
    await settle();
    expect(executeRaw).toHaveBeenCalledTimes(2);
  });

  it("does not write while read-only, and writes once it can", async () => {
    const { executeRaw, view } = setup(() => ({ success: true, modifiedAtMs: 20 }));
    view.rerender({ current: 0, modifiedAt: 10, readOnly: true });
    act(() => view.result.current.onChange("Draft"));
    await act(async () => void vi.advanceTimersByTime(NOTES_SAVE_DELAY_MS));
    expect(executeRaw).not.toHaveBeenCalled();
    view.rerender({ current: 0, modifiedAt: 10, readOnly: false });
    await act(async () => void vi.advanceTimersByTime(NOTES_SAVE_DELAY_MS));
    await settle();
    expect(executeRaw).toHaveBeenCalledTimes(1);
  });

  it("keeps the text on stale, says so, and writes again against the newer listing", async () => {
    const { executeRaw, view } = setup((call) =>
      call === 0 ? { success: false, code: "stale", error: "changed" } : { success: true }
    );
    act(() => view.result.current.onChange("Mine"));
    await act(async () => void vi.advanceTimersByTime(NOTES_SAVE_DELAY_MS));
    await settle();
    expect(view.result.current.error).toBeTruthy();
    expect(view.result.current.text).toBe("Mine");
    // A refreshed list does not clobber the text.
    view.rerender({ current: 0, modifiedAt: 10, slides: [slide(0, "Agent wrote"), slide(1, "")] });
    expect(view.result.current.text).toBe("Mine");
    expect(executeRaw).toHaveBeenCalledTimes(1);
    view.rerender({ current: 0, modifiedAt: 30, slides: [slide(0, "Agent wrote"), slide(1, "")] });
    await act(async () => void vi.advanceTimersByTime(NOTES_SAVE_DELAY_MS));
    await settle();
    expect(executeRaw).toHaveBeenCalledTimes(2);
    expect(executeRaw).toHaveBeenLastCalledWith(
      "editDesignPage",
      expect.objectContaining({ expectedModifiedAtMs: 30 }),
      { sessionId: "s1" }
    );
    expect(view.result.current.error).toBeNull();
  });

  it("reports a failed write and keeps the text", async () => {
    const { view } = setup(() => ({ success: false, error: "disk full" }));
    act(() => view.result.current.onChange("Mine"));
    await act(async () => void vi.advanceTimersByTime(NOTES_SAVE_DELAY_MS));
    await settle();
    expect(view.result.current.error).toBe("disk full");
    expect(view.result.current.text).toBe("Mine");
    act(() => view.result.current.dismissError());
    expect(view.result.current.error).toBeNull();
  });
});
