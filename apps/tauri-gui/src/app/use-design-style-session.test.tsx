// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useDesignStyleSession } from "./use-design-style-session.js";

type Mode = "off" | "editing" | "tweaking";

function setup(hasTokens: boolean | null, active: boolean, blocked = false) {
  const state = { mode: "off" as Mode };
  const edits = {
    get mode() {
      return state.mode;
    },
    hasTokens,
    startTweaks: vi.fn(() => {
      state.mode = "tweaking";
    }),
    end: vi.fn(async () => {
      state.mode = "off";
      return true;
    })
  };
  const hook = renderHook(
    (props: { active: boolean; blocked: boolean }) => useDesignStyleSession({ edits, ...props }),
    { initialProps: { active, blocked } }
  );
  return { hook, edits, state };
}

describe("useDesignStyleSession", () => {
  it("starts Fine-tune when the Style tab shows for a page with tokens, and ends it on leaving", () => {
    const { hook, edits } = setup(true, true);
    expect(edits.startTweaks).toHaveBeenCalledTimes(1);
    hook.rerender({ active: false, blocked: false });
    expect(edits.end).toHaveBeenCalledTimes(1);
  });

  it("starts nothing for a page without tokens, an unknown page or while blocked", () => {
    expect(setup(false, true).edits.startTweaks).not.toHaveBeenCalled();
    expect(setup(null, true).edits.startTweaks).not.toHaveBeenCalled();
    expect(setup(true, true, true).edits.startTweaks).not.toHaveBeenCalled();
  });

  it("does not cancel a session it did not start", () => {
    const { hook, edits, state } = setup(false, false);
    state.mode = "editing";
    hook.rerender({ active: false, blocked: false });
    expect(edits.end).not.toHaveBeenCalled();
  });

  it("starts again, reading the values anew, after the session ended", () => {
    const { hook, edits, state } = setup(true, true);
    hook.rerender({ active: true, blocked: false });
    state.mode = "off";
    hook.rerender({ active: true, blocked: false });
    expect(edits.startTweaks).toHaveBeenCalledTimes(2);
  });

  it("waits while an element edit holds the session", () => {
    const { hook, edits, state } = setup(true, false);
    state.mode = "editing";
    hook.rerender({ active: true, blocked: false });
    expect(edits.startTweaks).not.toHaveBeenCalled();
    state.mode = "off";
    hook.rerender({ active: true, blocked: false });
    expect(edits.startTweaks).toHaveBeenCalledTimes(1);
  });
});
