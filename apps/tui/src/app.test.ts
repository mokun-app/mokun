import { describe, expect, it } from "vitest";
import type { TUI } from "@earendil-works/pi-tui";

import type { ChatStore } from "../../tauri-gui/src/application/chat-store.js";
import { App } from "./app.js";

function host() {
  const tui = {
    requestRender: () => {},
    showOverlay: () => ({ hide: () => {}, setHidden: () => {}, focus: () => {} })
  } as unknown as TUI;
  return new App(tui, {} as ChatStore, process.cwd());
}

describe("dismissTop", () => {
  it("answers a box the runtime waits on instead of hiding it", () => {
    const app = host();
    const answers: string[] = [];
    const { panel } = app.list({ title: "Permission", items: [] });
    panel.options.onCancel = () => answers.push("deny");
    app.dismissTop();
    expect(answers).toEqual(["deny"]);
    expect(app.hasOverlay()).toBe(true);
  });

  it("closes an ordinary box, one level at a time", () => {
    const app = host();
    app.list({ title: "Outer", items: [] });
    app.list({ title: "Inner", items: [] });
    app.dismissTop();
    expect(app.hasOverlay()).toBe(true);
    app.dismissTop();
    expect(app.hasOverlay()).toBe(false);
  });
});
