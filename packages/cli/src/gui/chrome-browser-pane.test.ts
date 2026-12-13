import { describe, expect, it } from "vitest";

import { createChromeBrowserPaneSlot } from "./chrome-browser-pane.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";

const ctx = { configDir: "/invented/config", settings: {} } as unknown as GuiRuntimeContext;

describe("the user's own Chrome slot", () => {
  it("refuses a call for an engine the tool surface never offered", () => {
    const slot = createChromeBrowserPaneSlot(ctx, false);
    expect(slot.get()).toMatch(/was not offered/);
    slot.setOffered(false);
    expect(slot.get()).toMatch(/was not offered/);
    expect(slot.current()).toBeUndefined();
  });

  it("makes the host once the engine was offered, and never in an incognito chat", async () => {
    const slot = createChromeBrowserPaneSlot(ctx, false);
    slot.setOffered(true);
    const host = slot.get();
    expect(typeof host).toBe("object");
    expect(slot.get()).toBe(host);
    expect(slot.current()).toBe(host);
    await slot.dispose();
    const incognito = createChromeBrowserPaneSlot(ctx, true);
    incognito.setOffered(true);
    expect(incognito.get()).toMatch(/incognito/);
  });
});
