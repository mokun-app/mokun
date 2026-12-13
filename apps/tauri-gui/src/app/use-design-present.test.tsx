// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { INITIAL_APP_SHELL, type AppShellState } from "../application/app-shell-store.js";
import { useDesignPresent } from "./use-design-present.js";

// The Design tab with an open project: its preview is the browser slot.
const DESIGN_SHELL: AppShellState = {
  ...INITIAL_APP_SHELL,
  surface: "chat",
  designTab: true,
  designProjectId: "d1"
};

describe("useDesignPresent", () => {
  it("expands the native preview over the window, goes full screen and steps variants", () => {
    let shell: AppShellState = DESIGN_SHELL;
    const setShell = vi.fn((next: AppShellState | ((prev: AppShellState) => AppShellState)) => {
      shell = typeof next === "function" ? next(shell) : next;
    });
    const fullscreen = vi.fn();
    const select = vi.fn();
    const { result } = renderHook(() =>
      useDesignPresent({
        setShell: setShell as never,
        order: ["a", "b", "c"],
        current: "a",
        select,
        active: true,
        fullscreen
      })
    );
    act(() => result.current.start());
    expect(result.current.presenting).toBe(true);
    expect(shell.browserExpanded).toBe(true);
    expect(fullscreen).toHaveBeenLastCalledWith(true);

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft" }));
    });
    expect(select).toHaveBeenCalledWith("c");

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(result.current.presenting).toBe(false);
    expect(shell.browserExpanded).toBe(false);
    expect(fullscreen).toHaveBeenLastCalledWith(false);
  });

  function presenter(onStart?: () => void) {
    let shell: AppShellState = DESIGN_SHELL;
    const setShell = vi.fn((next: AppShellState | ((prev: AppShellState) => AppShellState)) => {
      shell = typeof next === "function" ? next(shell) : next;
    });
    const select = vi.fn();
    const hook = renderHook(() =>
      useDesignPresent({
        setShell: setShell as never,
        order: ["a", "b", "c"],
        current: "a",
        select,
        active: true,
        onStart
      })
    );
    return { hook, select };
  }

  it("ends the select mode when it starts", () => {
    const onStart = vi.fn();
    const { hook } = presenter(onStart);
    act(() => hook.result.current.start());
    expect(onStart).toHaveBeenCalledOnce();
  });

  it("presents the shown page alone or every variant", () => {
    const { hook, select } = presenter();
    act(() => hook.result.current.start("page"));
    expect(hook.result.current.scope).toBe("page");
    act(() => hook.result.current.step(1));
    expect(select, "one page has nowhere to step").not.toHaveBeenCalled();
    act(() => hook.result.current.stop());
    act(() => hook.result.current.start("all"));
    act(() => hook.result.current.step(1));
    expect(select).toHaveBeenCalledWith("b");
  });

  it("steps along the board's flow, fixed where it started", () => {
    const setShell = vi.fn();
    const select = vi.fn();
    const sequenceFrom = vi.fn((start: string | null) => (start === "a" ? ["a", "c", "b"] : []));
    const { result } = renderHook(() =>
      useDesignPresent({
        setShell: setShell as never,
        order: ["a", "b", "c"],
        sequenceFrom,
        current: "a",
        select,
        active: true
      })
    );
    act(() => result.current.start());
    expect(sequenceFrom).toHaveBeenCalledWith("a");
    act(() => result.current.step(1));
    expect(select).toHaveBeenLastCalledWith("c");
    act(() => result.current.step(-1));
    expect(select).toHaveBeenLastCalledWith("b");
    act(() => result.current.stop());
    act(() => result.current.start("page"));
    act(() => result.current.step(1));
    expect(select, "one page has nowhere to step").toHaveBeenCalledTimes(2);
  });

  describe("presenter view", () => {
    function deckPresenter(
      deck: { index: number; total: number } | null,
      pageKey = "s1/a.html",
      order: string[] = ["a", "b"]
    ) {
      let shell: AppShellState = DESIGN_SHELL;
      const setShell = vi.fn((next: AppShellState | ((prev: AppShellState) => AppShellState)) => {
        shell = typeof next === "function" ? next(shell) : next;
      });
      const select = vi.fn();
      const deckGo = vi.fn();
      const hook = renderHook(
        (props: { deck: { index: number; total: number } | null; pageKey?: string }) =>
          useDesignPresent({
            setShell: setShell as never,
            order,
            current: "a",
            select,
            active: true,
            deck: props.deck,
            deckGo,
            pageKey: props.pageKey ?? pageKey
          }),
        { initialProps: { deck } as { deck: typeof deck; pageKey?: string } }
      );
      return { hook, select, deckGo };
    }
    const press = (key: string, init: KeyboardEventInit = {}) =>
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key, cancelable: true, ...init }));
      });

    it("is on offer only for a deck page and only while presenting", () => {
      const page = deckPresenter(null);
      act(() => page.hook.result.current.start());
      expect(page.hook.result.current.presenterAvailable).toBe(false);
      act(() => page.hook.result.current.setPresenter(true));
      expect(page.hook.result.current.presenter).toBe(false);

      const deck = deckPresenter({ index: 0, total: 5 });
      expect(deck.hook.result.current.presenterAvailable).toBe(true);
      act(() => deck.hook.result.current.setPresenter(true));
      expect(deck.hook.result.current.presenter, "not while no presentation runs").toBe(false);
      act(() => deck.hook.result.current.start());
      expect(deck.hook.result.current.presenter).toBe(true);
    });

    it("turns the slides with the arrows in a deck that has no other variant, presenter view or not", () => {
      const alone = deckPresenter({ index: 0, total: 5 }, "s1/a.html", ["a"]);
      act(() => alone.hook.result.current.start());
      expect(alone.hook.result.current.presenter).toBe(false);
      press("ArrowRight");
      press("ArrowLeft");
      expect(alone.deckGo.mock.calls.map((call) => call[0])).toEqual([
        { command: "next" },
        { command: "prev" }
      ]);
      expect(alone.select).not.toHaveBeenCalled();

      // Other variants to step to: the arrows keep stepping them, as before.
      const several = deckPresenter({ index: 0, total: 5 });
      act(() => several.hook.result.current.start("all"));
      press("ArrowRight");
      expect(several.select).toHaveBeenCalledWith("b");
      expect(several.deckGo).not.toHaveBeenCalled();
    });

    it("drives the deck's slides with arrows, space and the page keys instead of the variants", () => {
      const { hook, select, deckGo } = deckPresenter({ index: 1, total: 5 });
      act(() => hook.result.current.start());
      act(() => hook.result.current.setPresenter(true));
      press("ArrowRight");
      press("PageDown");
      press(" ");
      press(" ", { shiftKey: true });
      press("ArrowLeft");
      press("PageUp");
      expect(deckGo.mock.calls.map((call) => call[0])).toEqual([
        { command: "next" },
        { command: "next" },
        { command: "next" },
        { command: "prev" },
        { command: "prev" },
        { command: "prev" }
      ]);
      expect(select).not.toHaveBeenCalled();
    });

    it("leaves Space to a focused button and keys to a field", () => {
      const { hook, deckGo } = deckPresenter({ index: 1, total: 5 });
      act(() => hook.result.current.start());
      act(() => hook.result.current.setPresenter(true));
      const button = document.createElement("button");
      const field = document.createElement("input");
      document.body.append(button, field);
      act(() => {
        button.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
        field.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      });
      expect(deckGo).not.toHaveBeenCalled();
      act(() => {
        button.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      });
      expect(deckGo).toHaveBeenCalledWith({ command: "next" });
      button.remove();
      field.remove();
    });

    it("steps back to the plain presentation on Escape, then ends it", () => {
      const { hook } = deckPresenter({ index: 0, total: 3 });
      act(() => hook.result.current.start());
      act(() => hook.result.current.setPresenter(true));
      press("Escape");
      expect(hook.result.current.presenting).toBe(true);
      expect(hook.result.current.presenter).toBe(false);
      press("Escape");
      expect(hook.result.current.presenting).toBe(false);
    });

    it("stays up while the deck reloads and starts plain in the next presentation", () => {
      const { hook } = deckPresenter({ index: 0, total: 3 });
      act(() => hook.result.current.start());
      act(() => hook.result.current.setPresenter(true));
      hook.rerender({ deck: null });
      expect(hook.result.current.presenter, "no slide is reported while the page reloads").toBe(
        true
      );
      hook.rerender({ deck: { index: 1, total: 3 } });
      expect(hook.result.current.presenter).toBe(true);
      act(() => hook.result.current.stop());
      hook.rerender({ deck: null });
      act(() => hook.result.current.start());
      expect(hook.result.current.presenter).toBe(false);
      expect(hook.result.current.presenterAvailable).toBe(false);
    });

    it("drops the presenter view when the shown page changes to one that is no deck", () => {
      const { hook } = deckPresenter({ index: 0, total: 3 });
      act(() => hook.result.current.start());
      act(() => hook.result.current.setPresenter(true));
      expect(hook.result.current.presenter).toBe(true);
      // A followed link leads to a plain page: the agent reports no slide.
      hook.rerender({ deck: null, pageKey: "s1/other.html" });
      expect(hook.result.current.presenterAvailable).toBe(false);
      expect(hook.result.current.presenter).toBe(false);
    });
  });
});
