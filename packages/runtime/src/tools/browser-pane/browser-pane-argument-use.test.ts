import { describe, expect, it } from "vitest";
import { ignoredArgumentNotes } from "./browser-pane-argument-use.js";
import { resolveBrowserPaneCall } from "./browser-pane-call.js";

describe("ignoredArgumentNotes", () => {
  it("names an argument the action does not read and where it belongs", () => {
    expect(
      ignoredArgumentNotes({ action: "wait", value: "ok", steps: [{ action: "tabs" }] })
    ).toEqual(["steps: ignored by wait, use action batch"]);
    expect(ignoredArgumentNotes({ action: "snapshot", delta_y: 400 })).toEqual([
      "delta_y: ignored by snapshot, use action scroll"
    ]);
    expect(
      ignoredArgumentNotes({ action: "snapshot", region: { x: 0, y: 0, width: 5, height: 5 } })
    ).toEqual(["region: ignored by snapshot, use action screenshot"]);
  });

  it("stays silent for the generic keys, aliases and nested target / options keys", () => {
    expect(
      ignoredArgumentNotes({
        action: "click",
        purpose: "open the menu",
        target: { role: "button", name: "Menu" },
        options: { button: "right", count: 2 },
        tabId: "tab-1",
        steps: [],
        region: ""
      })
    ).toEqual([]);
    expect(ignoredArgumentNotes({ action: "goto", url: "localhost:3000" })).toEqual([]);
    expect(ignoredArgumentNotes({ action: "scroll", dy: 300, ref: "e4" })).toEqual([]);
    expect(ignoredArgumentNotes({ action: "nope", steps: [1] })).toEqual([]);
  });

  it("flags an option that belongs to another action", () => {
    expect(ignoredArgumentNotes({ action: "click", ref: "e1", options: { scale: 0.5 } })).toEqual([
      "scale: ignored by click, use action screenshot"
    ]);
  });
});

describe("wait", () => {
  it("reads a purely numeric value as milliseconds", () => {
    expect(resolveBrowserPaneCall({ action: "wait", value: "8000" })).toEqual({
      action: "wait",
      text: undefined,
      ms: 8000
    });
    expect(resolveBrowserPaneCall({ action: "wait", value: "Welcome" })).toMatchObject({
      text: "Welcome"
    });
    expect(resolveBrowserPaneCall({ action: "wait", text: "2024", ms: 500 })).toMatchObject({
      text: "2024",
      ms: 500
    });
  });
});
