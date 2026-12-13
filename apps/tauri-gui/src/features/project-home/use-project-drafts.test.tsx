// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PROJECT_SAVE_DEBOUNCE_MS, useProjectDrafts } from "./use-project-drafts.js";

const stored = { name: "Garden", summary: "Plants", instructions: "Be kind." };

function setup(save = vi.fn(async () => undefined)) {
  const view = renderHook(
    (props: { stored: typeof stored }) => useProjectDrafts({ stored: props.stored, save }),
    { initialProps: { stored } }
  );
  return { view, save };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("project drafts", () => {
  it("writes only the changed fields after a pause", async () => {
    const { view, save } = setup();
    act(() => view.result.current.edit("summary", "Herbs"));
    expect(save).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(PROJECT_SAVE_DEBOUNCE_MS));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ summary: "Herbs" });
  });

  it("flushes what is edited at once when the section is left", async () => {
    const { view, save } = setup();
    act(() => view.result.current.edit("instructions", "Be brief."));
    await act(() => view.result.current.flush());
    expect(save).toHaveBeenCalledWith({ instructions: "Be brief." });
    await act(() => vi.advanceTimersByTimeAsync(PROJECT_SAVE_DEBOUNCE_MS * 2));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("flushes on leaving the home", async () => {
    const { view, save } = setup();
    act(() => view.result.current.edit("name", "Allotment"));
    view.unmount();
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledWith({ name: "Allotment" });
  });

  it("never writes an empty name and falls back to the stored one on leaving", async () => {
    const { view, save } = setup();
    act(() => view.result.current.edit("name", "   "));
    await act(() => vi.advanceTimersByTimeAsync(PROJECT_SAVE_DEBOUNCE_MS));
    expect(save).not.toHaveBeenCalled();
    await act(() => view.result.current.flush());
    expect(save).not.toHaveBeenCalled();
    expect(view.result.current.name).toBe("Garden");
  });

  it("follows the runtime's record for fields nobody is editing", () => {
    const { view } = setup();
    act(() => view.result.current.edit("summary", "Mine"));
    view.rerender({ stored: { name: "Garden 2", summary: "Theirs", instructions: "Rules." } });
    expect(view.result.current.name).toBe("Garden 2");
    expect(view.result.current.instructions).toBe("Rules.");
    expect(view.result.current.summary).toBe("Mine");
  });
});
