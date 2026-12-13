/**
 * Wiring of the newer pane actions: the host's `interactions` hands the live
 * page, viewport and session to the module that owns each action. The owner
 * modules are mocked here; their own tests cover what they do.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Page } from "playwright";
import { BrowserPaneHost } from "./browser-pane-host.js";
import { BrowserPaneInteractions } from "./browser-pane-interactions.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";

const modules = vi.hoisted(() => ({
  hoverTarget: vi.fn(async () => ({ ok: true })),
  dragTarget: vi.fn(async () => ({ ok: true })),
  setFieldValue: vi.fn(async () => ({ ok: true })),
  findOnPage: vi.fn(async () => ({ matches: [], truncated: false })),
  emulateViewport: vi.fn(async () => ({ ok: true }))
}));

vi.mock("./browser-pane-pointer.js", () => ({
  hoverTarget: modules.hoverTarget,
  dragTarget: modules.dragTarget,
  clickWithOptions: vi.fn()
}));
vi.mock("./browser-pane-form.js", () => ({ setFieldValue: modules.setFieldValue }));
vi.mock("./browser-pane-find.js", () => ({ findOnPage: modules.findOnPage }));
vi.mock("./browser-pane-emulation.js", () => ({ emulateViewport: modules.emulateViewport }));

const page = { url: () => "http://shop.test/" } as unknown as Page;
const viewport = { width: 900, height: 600 };
const session = { page, viewport } as unknown as BrowserPanePageSession;
const done = { ok: true, url: "http://shop.test/", title: "Shop" };

function interactions() {
  const act = vi.fn(
    async (run: (page: Page, session: BrowserPanePageSession) => Promise<unknown>) => {
      await run(page, session);
      return done;
    }
  );
  return {
    act,
    interactions: new BrowserPaneInteractions({ act, session: () => session })
  };
}

beforeEach(() => vi.clearAllMocks());

describe("BrowserPaneInteractions", () => {
  it("runs hover, drag and set_value on the live page with the viewport the tab is shown at", async () => {
    const { interactions: i, act } = interactions();
    expect(await i.hover({ ref: "e1" })).toBe(done);
    expect(modules.hoverTarget).toHaveBeenCalledWith(page, { ref: "e1" }, viewport);
    await i.drag({ ref: "e1" }, { ref: "e2" });
    expect(modules.dragTarget).toHaveBeenCalledWith(page, { ref: "e1" }, { ref: "e2" }, viewport);
    await i.setValue({ ref: "e3" }, ["Red"]);
    expect(modules.setFieldValue).toHaveBeenCalledWith(page, { ref: "e3" }, ["Red"], viewport);
    expect(act).toHaveBeenCalledTimes(3);
  });

  it("finds on the live page without an action run, and emulates with the session", async () => {
    const { interactions: i, act } = interactions();
    await i.find({ target: { text: "cart" }, limit: 5 });
    expect(modules.findOnPage).toHaveBeenCalledWith(page, { target: { text: "cart" }, limit: 5 });
    expect(act).not.toHaveBeenCalled();
    await i.emulate({ preset: "mobile" });
    expect(modules.emulateViewport).toHaveBeenCalledWith(session, { preset: "mobile" });
  });
});

describe("BrowserPaneInteractions.reset", () => {
  it("resets as the user: the desktop preset, and no agent caption for it", async () => {
    modules.emulateViewport.mockResolvedValueOnce({
      ok: true,
      label: "Reset the viewport",
      detail: "Viewport 900x600 (follows the pane)."
    } as never);
    const outcomes: unknown[] = [];
    const act = vi.fn(
      async (run: (page: Page, session: BrowserPanePageSession) => Promise<unknown>) => {
        outcomes.push(await run(page, session));
        return done;
      }
    );
    const reset = await new BrowserPaneInteractions({ act, session: () => session }).reset();
    expect(reset).toBe(done);
    expect(modules.emulateViewport).toHaveBeenCalledWith(session, { preset: "desktop" });
    expect(outcomes).toEqual([{ ok: true, detail: "Viewport 900x600 (follows the pane)." }]);
  });
});

describe("BrowserPaneHost.interactions without a page", () => {
  it("answers like every page action: no page is open", async () => {
    const host = new BrowserPaneHost();
    const hovered = await host.interactions.hover({ ref: "e1" });
    expect(hovered).toMatchObject({ ok: false, url: "", title: "" });
    expect(hovered.error).toMatch(/No page is open/);
    expect((await host.interactions.drag({ ref: "e1" }, { ref: "e2" })).ok).toBe(false);
    expect((await host.interactions.setValue({ ref: "e1" }, true)).ok).toBe(false);
    expect((await host.interactions.emulate({ preset: "desktop" })).ok).toBe(false);
    await expect(host.interactions.find({ target: { text: "x" } })).rejects.toThrow(
      /No page is open/
    );
    await host.dispose();
  });
});
