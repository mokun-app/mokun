// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DesignEditAnswer } from "./design-edit-requests.js";
import { recordingClock } from "../test/recording-moment-clock.js";
import { useDesignDirectEdit, type DirectEditMessage } from "./use-design-direct-edit.js";

const reorder = {
  kind: "reorder" as const,
  selector: "#a",
  relativeTo: "#b",
  position: "after" as const
};

function setup(answer: DesignEditAnswer = { css: "#a{margin:8px}", modifiedAtMs: 50 }) {
  const write = vi.fn(async () => answer);
  const reselect = vi.fn();
  const reload = vi.fn();
  type Props = {
    page: { sessionId: string; ref: string; modifiedAt?: number } | null;
    typing: boolean;
    selected: boolean;
    blocked: boolean;
    reloadAfterWrite?: boolean;
  };
  const hook = renderHook(
    (props: Props) =>
      useDesignDirectEdit({
        write,
        reselect,
        reload,
        reloadAfterWrite: false,
        ...props
      }),
    {
      initialProps: {
        page: { sessionId: "s1", ref: "a.html", modifiedAt: 10 },
        typing: false,
        selected: true,
        blocked: false
      } as Props
    }
  );
  return { hook, write, reselect, reload };
}

describe("useDesignDirectEdit", () => {
  it("is on while an element is selected and none is typed into and the page can be acted on", () => {
    const { hook } = setup();
    expect(hook.result.current.enabled).toBe(true);
    for (const off of [{ typing: true }, { selected: false }, { blocked: true }, { page: null }]) {
      hook.rerender({
        page: { sessionId: "s1", ref: "a.html", modifiedAt: 10 },
        typing: false,
        selected: true,
        blocked: false,
        ...off
      });
      expect(hook.result.current.enabled, JSON.stringify(off)).toBe(false);
    }
  });

  it("writes the gesture as it is, shows its saved rules until the listing catches up, and follows a moved element", async () => {
    const { hook, write, reselect, reload } = setup();
    const message: DirectEditMessage = { edit: reorder, selection: ["#a:nth-child(2)"] };
    act(() => hook.result.current.onDirectEdit(message));
    await waitFor(() => expect(hook.result.current.css).toBe("#a{margin:8px}"));
    expect(write).toHaveBeenCalledWith(reorder, true);
    expect(reselect).toHaveBeenCalledWith("#a:nth-child(2)");
    expect(reload, "the listing shows this write landing").not.toHaveBeenCalled();

    hook.rerender({
      page: { sessionId: "s1", ref: "a.html", modifiedAt: 50 },
      typing: false,
      selected: true,
      blocked: false
    });
    expect(hook.result.current.css).toBeNull();
  });

  it("loads a linked file after the write, which has no listed time", async () => {
    const { hook, reload } = setup();
    hook.rerender({
      page: { sessionId: "s1", ref: "linked.html" },
      typing: false,
      selected: true,
      blocked: false,
      reloadAfterWrite: true
    });
    act(() => hook.result.current.onDirectEdit({ edit: reorder }));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(hook.result.current.css, "nothing to show it against").toBeNull();
  });

  it("loads the page again and says why when the write is refused", async () => {
    const { hook, reload, reselect } = setup({ error: "That element cannot be placed there." });
    act(() => hook.result.current.onDirectEdit({ edit: reorder, selection: ["#a"] }));
    await waitFor(() =>
      expect(hook.result.current.error).toBe("That element cannot be placed there.")
    );
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reselect).not.toHaveBeenCalled();
    expect(hook.result.current.css).toBeNull();
    act(() => hook.result.current.dismissError());
    expect(hook.result.current.error).toBeNull();
  });

  it("writes an image's file and alt text the same way, one change each, and a replaced linked file loads again", async () => {
    const { hook, write, reload } = setup({ css: null, modifiedAtMs: 60 });
    hook.rerender({
      page: { sessionId: "s1", ref: "linked.html" },
      typing: false,
      selected: true,
      blocked: false,
      reloadAfterWrite: true
    });
    const swap = { kind: "image" as const, selector: "figure img", attachmentId: "att-1" };
    act(() => hook.result.current.onDirectEdit({ edit: swap }));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(write).toHaveBeenCalledWith(swap, true);
    const alt = {
      kind: "attribute" as const,
      selector: "figure img",
      name: "alt" as const,
      value: "x"
    };
    act(() => hook.result.current.onDirectEdit({ edit: alt }));
    await waitFor(() => expect(write).toHaveBeenLastCalledWith(alt, true));
  });

  it("shows a refusal of the image in the same place as any write's, and a failure before the write", async () => {
    const { hook } = setup({ error: "That element is not a picture." });
    act(() =>
      hook.result.current.onDirectEdit({
        edit: { kind: "image", selector: "p", attachmentId: "att-1" }
      })
    );
    await waitFor(() => expect(hook.result.current.error).toBe("That element is not a picture."));
    act(() => hook.result.current.report("The picture could not be stored."));
    expect(hook.result.current.error).toBe("The picture could not be stored.");
    act(() => hook.result.current.dismissError());
    expect(hook.result.current.error).toBeNull();
  });

  it("writes gestures one after the other", async () => {
    const order: string[] = [];
    let release: (() => void) | undefined;
    const write = vi.fn(async (edit: { selector: string }) => {
      order.push(`start ${edit.selector}`);
      if (edit.selector === "#a") await new Promise<void>((resolve) => (release = resolve));
      order.push(`end ${edit.selector}`);
      return { css: null, modifiedAtMs: 1 };
    });
    const hook = renderHook(() =>
      useDesignDirectEdit({
        page: { sessionId: "s1", ref: "a.html", modifiedAt: 1 },
        typing: false,
        selected: true,
        blocked: false,
        write: write as never,
        reselect: vi.fn(),
        reload: vi.fn(),
        reloadAfterWrite: false
      })
    );
    act(() => {
      hook.result.current.onDirectEdit({ edit: { ...reorder, selector: "#a" } });
      hook.result.current.onDirectEdit({ edit: { ...reorder, selector: "#b" } });
    });
    await waitFor(() => expect(order).toEqual(["start #a"]));
    release?.();
    await waitFor(() => expect(order).toEqual(["start #a", "end #a", "start #b", "end #b"]));
  });

  describe("timing", () => {
    const run = (write: () => Promise<DesignEditAnswer>) => {
      const timing = recordingClock();
      const hook = renderHook(() =>
        useDesignDirectEdit({
          page: { sessionId: "s1", ref: "a.html", modifiedAt: 10 },
          typing: false,
          selected: true,
          blocked: false,
          write,
          reselect: vi.fn(),
          reload: vi.fn(),
          reloadAfterWrite: false,
          moments: timing.clock
        })
      );
      act(() => hook.result.current.onDirectEdit({ edit: reorder }));
      return { hook, timing };
    };

    it("times a gesture from its end until the page shows the write, named by its kind", async () => {
      const { hook, timing } = run(async () => ({ css: null, modifiedAtMs: 50 }));
      await waitFor(() => expect(hook.result.current.css).toBeNull());
      await Promise.resolve();
      timing.paint("s1/a.html");
      expect(timing.sent.map((entry) => entry.report)).toMatchObject([
        { moment: "edit_painted", variant: "reorder", outcome: "ok" }
      ]);
    });

    it("reports a refused gesture as never painted", async () => {
      const { hook, timing } = run(async () => ({ error: "No." }));
      await waitFor(() => expect(hook.result.current.error).toBe("No."));
      expect(timing.sent.map((entry) => entry.report)).toMatchObject([
        { moment: "edit_painted", variant: "reorder", outcome: "failed" }
      ]);
    });
  });
});
