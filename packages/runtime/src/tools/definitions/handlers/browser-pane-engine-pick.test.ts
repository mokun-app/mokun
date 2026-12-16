import { describe, expect, it } from "vitest";

import type { BrowserPaneHost } from "../../browser-pane/browser-pane-host.js";
import { pickBrowserPaneHost } from "./browser-pane-tool-handlers.js";

const pane = { name: "pane" } as unknown as BrowserPaneHost;
const chrome = { name: "chrome" } as unknown as BrowserPaneHost;

describe("pickBrowserPaneHost", () => {
  it("runs on the pane unless the call names the user's Chrome", () => {
    expect(pickBrowserPaneHost({ action: "tabs" }, { pane })).toEqual({ host: pane });
    expect(
      pickBrowserPaneHost({ action: "tabs", engine: "pane" }, { pane, chrome: () => chrome })
    ).toEqual({
      host: pane
    });
  });

  it("runs on the Chrome host when the session offers one", () => {
    expect(
      pickBrowserPaneHost({ action: "tabs", engine: "chrome" }, { pane, chrome: () => chrome })
    ).toEqual({ host: chrome, other: pane });
  });

  it("names the other browser only once the chat made it", () => {
    expect(pickBrowserPaneHost({ action: "click" }, { pane, openedChrome: () => chrome })).toEqual({
      host: pane,
      other: chrome
    });
  });

  it("answers with the reason when the session cannot (an incognito chat), or has no such host", () => {
    const refused = pickBrowserPaneHost(
      { action: "click", engine: "chrome" },
      { pane, chrome: () => "Not in incognito." }
    );
    expect(refused).toHaveProperty("answer");
    expect(JSON.parse((refused as { answer: string }).answer)).toEqual({
      success: false,
      action: "click",
      error: "Not in incognito."
    });
    const none = pickBrowserPaneHost({ action: "click", engine: "chrome" }, { pane });
    expect(JSON.parse((none as { answer: string }).answer).error).toMatch(/not available/);
  });
});
