import { describe, expect, it } from "vitest";
import type { Page } from "playwright";
import {
  describeBrowserPaneTarget,
  normalizeBrowserPaneRef,
  resolveBrowserPaneTarget,
  validateBrowserPaneTarget
} from "./browser-pane-targets.js";

const viewport = { width: 1280, height: 800 };

describe("validateBrowserPaneTarget", () => {
  it("resolves in order selector → role → text → point", () => {
    expect(
      validateBrowserPaneTarget({ selector: "#go", role: "button", text: "Go", x: 1, y: 2 })
    ).toMatchObject({
      ok: true,
      kind: "selector",
      target: { selector: "#go" }
    });
    expect(validateBrowserPaneTarget({ role: " Button ", name: "Sign in", text: "x" })).toEqual({
      ok: true,
      kind: "role",
      target: { role: "button", name: "Sign in" }
    });
    expect(validateBrowserPaneTarget({ text: "Pricing", x: 5, y: 5 })).toEqual({
      ok: true,
      kind: "text",
      target: { text: "Pricing" }
    });
    expect(validateBrowserPaneTarget({ x: 10, y: 20, nth: 3 }, viewport)).toEqual({
      ok: true,
      kind: "point",
      target: { x: 10, y: 20 }
    });
  });

  it("treats a lone name as visible text and keeps nth", () => {
    expect(validateBrowserPaneTarget({ name: "Docs", nth: 1.7 })).toEqual({
      ok: true,
      kind: "text",
      target: { text: "Docs", nth: 1 }
    });
  });

  it("rejects missing, partial and out-of-viewport targets", () => {
    expect(validateBrowserPaneTarget(undefined).ok).toBe(false);
    expect(validateBrowserPaneTarget({ selector: "   " }).ok).toBe(false);
    expect(validateBrowserPaneTarget({ x: 10 })).toEqual({
      ok: false,
      error: "Coordinates need both x and y."
    });
    expect(validateBrowserPaneTarget({ x: -1, y: 4 }).ok).toBe(false);
    expect(validateBrowserPaneTarget({ x: 2000, y: 4 }, viewport).ok).toBe(false);
    expect(validateBrowserPaneTarget({ x: Number.NaN, y: 4 }).ok).toBe(false);
  });
});

describe("describeBrowserPaneTarget", () => {
  it("builds short sentence-case labels", () => {
    expect(describeBrowserPaneTarget({ role: "button", name: "Sign in" })).toBe("“Sign in”");
    expect(describeBrowserPaneTarget({ role: "textbox" })).toBe("the textbox");
    expect(describeBrowserPaneTarget({ x: 10.4, y: 20.6 })).toBe("(10, 21)");
    const long = describeBrowserPaneTarget({ text: "a ".repeat(80) });
    expect(long.length).toBeLessThanOrEqual(62);
    expect(long.endsWith("…”")).toBe(true);
  });
});

describe("snapshot refs", () => {
  it("reads a ref in the spellings a model copies it in", () => {
    for (const spelled of ["e12", "E12", "ref=e12", "[ref=e12]", " e12 "]) {
      expect(normalizeBrowserPaneRef(spelled)).toBe("e12");
    }
    expect(normalizeBrowserPaneRef("f1e7")).toBe("f1e7");
    for (const other of ["#e12", "e", "12", "div.e12", "ref=", "", undefined]) {
      expect(normalizeBrowserPaneRef(other)).toBeUndefined();
    }
  });

  it("makes a ref win over every other key and keeps the rest as its fallback", () => {
    expect(
      validateBrowserPaneTarget({
        ref: "e5",
        selector: "#a",
        role: "Button",
        name: "Save",
        nth: 2,
        x: 1,
        y: 2
      })
    ).toEqual({
      ok: true,
      kind: "ref",
      target: { ref: "e5", selector: "#a", role: "button", name: "Save", nth: 2 }
    });
    expect(describeBrowserPaneTarget({ ref: "e5" })).toBe("ref e5");
    expect(describeBrowserPaneTarget({ ref: "e5", name: "Save" })).toBe("“Save”");
  });
});

describe("resolveBrowserPaneTarget: stale ref", () => {
  function fakePage(present: string[]): Page {
    const locator = (query: string) => ({
      count: async () => (present.includes(query) ? 1 : 0),
      filter: () => ({ count: async () => 1, nth: () => ({ query }) }),
      nth: () => ({ query })
    });
    const frame = { locator };
    return {
      locator,
      mainFrame: () => frame,
      frames: () => [frame],
      waitForTimeout: async () => undefined
    } as unknown as Page;
  }

  it("falls back to the selector beside a ref that is not on the page and says so", async () => {
    const validated = validateBrowserPaneTarget({ ref: "e1", selector: "#againLink" });
    if (!validated.ok) throw new Error("expected a valid target");
    const resolved = await resolveBrowserPaneTarget(fakePage(["#againLink"]), validated);
    expect(resolved.kind).toBe("locator");
    expect(resolved).toMatchObject({
      detail: expect.stringContaining("ref e1 was stale")
    });
    expect((resolved as { detail: string }).detail).toContain("selector");
  });

  it("keeps a live ref and the plain error when no other locator is given", async () => {
    const live = validateBrowserPaneTarget({ ref: "e1", selector: "#againLink" });
    if (!live.ok) throw new Error("expected a valid target");
    const found = await resolveBrowserPaneTarget(fakePage(["aria-ref=e1"]), live);
    expect(found).toMatchObject({ kind: "locator" });
    expect(found).not.toHaveProperty("detail");

    const bare = validateBrowserPaneTarget({ ref: "e1" });
    if (!bare.ok) throw new Error("expected a valid target");
    expect(await resolveBrowserPaneTarget(fakePage([]), bare)).toMatchObject({
      kind: "missing",
      error: expect.stringContaining("Ref e1 is not on the page")
    });
  });
});
