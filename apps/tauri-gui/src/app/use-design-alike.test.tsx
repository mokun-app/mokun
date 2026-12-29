// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { frameEditingProps, useDesignEdit } from "./use-design-edit.js";

const anchor = (selector: string) => ({
  selector,
  label: "Card",
  rect: { x: 0, y: 0, width: 10, height: 10 },
  viewport: { width: 100, height: 100 }
});

type Params = { edit?: { kind: string }; preview?: boolean; selector?: string; props?: object };

/** A runtime with three alike elements, one of which sets a colour of its own. */
function store(refuseList?: Record<string, unknown>) {
  const calls: Array<{ method: string; params: Params }> = [];
  let modifiedAtMs = 10;
  const executeRaw = vi.fn(async (method: string, params: Params) => {
    calls.push({ method, params });
    if (method === "listAlikeDesignElements") {
      const colored = params.props !== undefined && "color" in params.props;
      return {
        kind: "ok" as const,
        result: refuseList ?? {
          success: true,
          selectors: colored ? ["#a", "#b"] : ["#a", "#b", "#c"],
          kept: colored ? ["#c"] : [],
          own: { "font-size": "12px" }
        }
      };
    }
    if (method === "editDesignPage") {
      return {
        kind: "ok" as const,
        result: params.preview
          ? { success: true, css: "x{}" }
          : { success: true, css: "x{}", modifiedAtMs: (modifiedAtMs += 1) }
      };
    }
    return { kind: "ok" as const, result: { success: true } };
  });
  const writes = () =>
    calls
      .filter((call) => call.method === "editDesignPage" && !call.params.preview)
      .map((call) => call.params.edit);
  return { calls, writes, executeRaw };
}

async function picked(fake = store()) {
  const page = { sessionId: "s", ref: "artifacts/a/a.html", modifiedAt: 10 };
  const hook = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
  act(() => hook.result.current.beginEdit({ anchor: anchor("#a"), style: {} }));
  await waitFor(() => expect(hook.result.current.alike).not.toBeNull());
  return { fake, ...hook };
}

const flush = async (result: { current: ReturnType<typeof useDesignEdit> }) => {
  await act(async () => {
    await result.current.flush();
  });
};

describe("useDesignEdit on all alike", () => {
  it("offers the wider scope, starting at this one", async () => {
    const { result } = await picked();
    expect(result.current.alike).toMatchObject({ count: 3, kept: 0, all: false, outlined: [] });
  });

  it("outlines the others while the choice is pointed at, and writes nothing", async () => {
    const { fake, result } = await picked();
    act(() => result.current.alike!.setPeeking(true));
    expect(result.current.alike).toMatchObject({ all: false, outlined: ["#b", "#c"] });
    act(() => result.current.alike!.setPeeking(false));
    expect(result.current.alike?.outlined).toEqual([]);
    expect(fake.writes()).toEqual([]);
  });

  it("writes the changes already made, and every later one, to all", async () => {
    const { fake, result } = await picked();
    act(() => result.current.setStyle("color", "red"));
    await flush(result);
    await waitFor(() => expect(result.current.alike?.kept).toBe(1));

    act(() => result.current.alike!.setAll(true));
    expect(result.current.hasDrafts).toBe(true);
    await flush(result);
    act(() => result.current.setStyle("font-size", "20px"));
    await flush(result);

    const previous = { "font-size": "12px" };
    expect(fake.writes()).toEqual([
      { kind: "style", selector: "#a", props: { color: "red" } },
      { kind: "style", selector: "#a", props: { color: "red" }, alike: true, previous },
      {
        kind: "style",
        selector: "#a",
        props: { color: "red", "font-size": "20px" },
        alike: true,
        previous
      }
    ]);
    expect(frameEditingProps(result.current).alsoChanged).toEqual(["#b"]);
  });

  it("carries two quick changes into one write and previews them on all", async () => {
    const { fake, result } = await picked();
    act(() => result.current.alike!.setAll(true));
    act(() => result.current.setStyle("color", "red"));
    act(() => result.current.setStyle("color", "green"));
    await flush(result);
    expect(fake.writes()).toEqual([
      {
        kind: "style",
        selector: "#a",
        props: { color: "green" },
        alike: true,
        previous: { "font-size": "12px" }
      }
    ]);
    const previews = fake.calls.filter((call) => call.params.preview);
    expect(previews.length).toBeGreaterThan(0);
    expect(previews.every((call) => "alike" in call.params.edit!)).toBe(true);
  });

  it("writes what is pending to all, then only the picked element after switching back", async () => {
    const { fake, result } = await picked();
    act(() => result.current.alike!.setAll(true));
    act(() => result.current.setStyle("color", "red"));
    await act(async () => result.current.alike!.setAll(false));
    await waitFor(() => expect(result.current.alike?.all).toBe(false));
    act(() => result.current.setStyle("font-size", "20px"));
    await flush(result);
    expect(fake.writes()).toMatchObject([
      { props: { color: "red" }, alike: true },
      { kind: "style", selector: "#a", props: { "font-size": "20px" } }
    ]);
    expect(fake.writes()[1]).not.toHaveProperty("alike");
  });

  it("writes to all what was pending when another element is picked, and starts that one at this one", async () => {
    const { fake, result } = await picked();
    act(() => result.current.alike!.setAll(true));
    act(() => result.current.setStyle("color", "red"));
    await act(async () => result.current.beginEdit({ anchor: anchor("#b"), style: {} }));
    expect(fake.writes()).toMatchObject([{ selector: "#a", alike: true }]);
    await waitFor(() => expect(result.current.alike?.all).toBe(false));
    act(() => result.current.setStyle("color", "blue"));
    await flush(result);
    expect(fake.writes()[1]).toEqual({ kind: "style", selector: "#b", props: { color: "blue" } });
  });

  it("starts over after the page was stepped back", async () => {
    const { fake, result } = await picked();
    act(() => result.current.setStyle("color", "red"));
    await flush(result);
    act(() => result.current.alike!.setAll(true));
    await flush(result);
    act(() => result.current.rebase(50));
    await waitFor(() => expect(result.current.alike).toMatchObject({ all: false, kept: 0 }));
    expect(fake.calls.filter((call) => call.method === "listAlikeDesignElements").at(-1)).toEqual({
      method: "listAlikeDesignElements",
      params: { ref: "artifacts/a/a.html", selector: "#a" }
    });
  });

  it("shows why a page with too many of a kind offers no wider scope", async () => {
    const fake = store({ success: false, code: "edit_alike_too_many", error: "Too many." });
    const { result } = await picked(fake);
    expect(result.current.alike).toMatchObject({ refusal: "Too many.", all: false });
  });
});
