import { describe, expect, it } from "vitest";

import { parseExtensionEvent } from "./extension-protocol.js";

describe("parseExtensionEvent", () => {
  it("types a well-formed debugger event and keeps its optional params", () => {
    const event = parseExtensionEvent({
      method: "chrome.debugger.onEvent",
      params: [{ tabId: 7, sessionId: "s1" }, "Page.loadEventFired", { timestamp: 1 }]
    });
    expect(event).toEqual({
      method: "chrome.debugger.onEvent",
      params: [{ tabId: 7, sessionId: "s1" }, "Page.loadEventFired", { timestamp: 1 }]
    });
  });

  it("types tab, removal, detach and handshake events", () => {
    const tab = {
      id: 3,
      index: 0,
      windowId: 1,
      active: true,
      pinned: false,
      url: "https://a.test/"
    };
    expect(parseExtensionEvent({ method: "chrome.tabs.onCreated", params: [tab] })?.params).toEqual(
      [tab]
    );
    expect(
      parseExtensionEvent({
        method: "chrome.tabs.onRemoved",
        params: [3, { windowId: 1, isWindowClosing: false }]
      })?.params
    ).toEqual([3, { windowId: 1, isWindowClosing: false }]);
    expect(
      parseExtensionEvent({ method: "chrome.debugger.onDetach", params: [{ tabId: 3 }, "closed"] })
    ).not.toBeNull();
    expect(parseExtensionEvent({ method: "extension.initialized" })).toEqual({
      method: "extension.initialized",
      params: []
    });
  });

  it("drops frames of an unknown method or with params of the wrong shape", () => {
    expect(
      parseExtensionEvent({ method: "chrome.windows.onFocusChanged", params: [1] })
    ).toBeNull();
    expect(parseExtensionEvent({ method: "chrome.tabs.onCreated", params: "x" })).toBeNull();
    expect(
      parseExtensionEvent({ method: "chrome.tabs.onCreated", params: [{ id: 1 }] })
    ).toBeNull();
    expect(parseExtensionEvent({ method: "chrome.tabs.onRemoved", params: ["3", {}] })).toBeNull();
    expect(parseExtensionEvent({ method: "chrome.debugger.onEvent", params: [{}, 5] })).toBeNull();
  });
});
