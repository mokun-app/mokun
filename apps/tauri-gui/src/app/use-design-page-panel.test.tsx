// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { StorageLike } from "../application/storage.js";
import { useDesignPagePanel } from "./use-design-page-panel.js";

function memory(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key)
  };
}

interface Props {
  designId: string | null;
  hasPage: boolean;
  fills: boolean;
}

function setup(initial: Partial<Props> = {}, storage: StorageLike = memory()) {
  const leaveFill = vi.fn();
  const hook = renderHook((props: Props) => useDesignPagePanel({ ...props, leaveFill, storage }), {
    initialProps: { designId: "site", hasPage: true, fills: false, ...initial }
  });
  return { hook, leaveFill, storage };
}

/** A row wide enough for the page to keep its standard width beside the panel. */
const WIDE = 1200;
const NARROW = 600;

describe("useDesignPagePanel open by default", () => {
  it("opens by itself on a wide preview with a page, and stays closed on a narrow one", () => {
    const wide = setup();
    expect(wide.hook.result.current.shown).toBe(false);
    act(() => wide.hook.result.current.reportRow(WIDE));
    expect(wide.hook.result.current.shown).toBe(true);

    const narrow = setup();
    act(() => narrow.hook.result.current.reportRow(NARROW));
    expect(narrow.hook.result.current.shown).toBe(false);
  });

  it("stays closed while no page is shown", () => {
    const { hook } = setup({ hasPage: false });
    act(() => hook.result.current.reportRow(WIDE));
    expect(hook.result.current.shown).toBe(false);
  });

  it("remembers what the user chose per design, over the default", () => {
    const { hook } = setup();
    act(() => hook.result.current.reportRow(WIDE));
    act(() => hook.result.current.toggle());
    expect(hook.result.current.shown).toBe(false);
    hook.rerender({ designId: "deck", hasPage: true, fills: false });
    expect(hook.result.current.shown).toBe(true);
    hook.rerender({ designId: "site", hasPage: true, fills: false });
    expect(hook.result.current.shown).toBe(false);
  });

  it("opens on a narrow preview when the user asks", () => {
    const { hook } = setup();
    act(() => hook.result.current.reportRow(NARROW));
    act(() => hook.result.current.toggle());
    expect(hook.result.current.shown).toBe(true);
  });
});

describe("useDesignPagePanel tabs", () => {
  it("opens on the tab it last showed", () => {
    const { hook } = setup();
    act(() => hook.result.current.reportRow(WIDE));
    act(() => hook.result.current.setTab("history"));
    act(() => hook.result.current.toggle());
    act(() => hook.result.current.toggle());
    expect(hook.result.current.shown).toBe(true);
    expect(hook.result.current.tab).toBe("history");
  });

  it("leaves Comments and History for Change on Escape, and nothing else", () => {
    const { hook } = setup();
    act(() => hook.result.current.reportRow(WIDE));
    let left = true;
    act(() => void (left = hook.result.current.leaveSideTab()));
    expect(left).toBe(false);
    act(() => hook.result.current.setTab("comments"));
    act(() => void (left = hook.result.current.leaveSideTab()));
    expect(left).toBe(true);
    expect(hook.result.current.tab).toBe("change");
    expect(hook.result.current.shown).toBe(true);
  });
});

describe("useDesignPagePanel fill mode and memory", () => {
  it("fill mode hides the panel without closing it, and the toggle leaves fill mode", () => {
    const { hook, leaveFill } = setup();
    act(() => hook.result.current.reportRow(WIDE));
    hook.rerender({ designId: "site", hasPage: true, fills: true });
    expect(hook.result.current.shown).toBe(false);
    act(() => hook.result.current.toggle());
    expect(leaveFill).toHaveBeenCalledTimes(1);
    hook.rerender({ designId: "site", hasPage: true, fills: false });
    expect(hook.result.current.shown).toBe(true);
  });

  it("starts every design on Change and keeps the width across launches", () => {
    const storage = memory();
    const first = setup({}, storage);
    act(() => first.hook.result.current.setTab("history"));
    first.hook.rerender({ designId: "deck", hasPage: true, fills: false });
    expect(first.hook.result.current.tab).toBe("change");
    act(() => first.hook.result.current.setWidth(380));
    first.hook.unmount();

    const second = setup({ designId: "deck" }, storage);
    expect(second.hook.result.current.storedWidth).toBe(380);
  });
});
