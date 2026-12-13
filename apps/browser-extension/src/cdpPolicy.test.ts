import { describe, expect, it } from "vitest";
import { checkCdpMethod } from "./cdpPolicy";

describe("checkCdpMethod", () => {
  it.each([
    "Network.setCookie",
    "Network.setCookies",
    "Network.deleteCookies",
    "Storage.setCookies",
    "Storage.clearDataForOrigin",
    "Storage.clearDataForStorageKey",
    "IndexedDB.deleteDatabase",
    "CacheStorage.deleteCache",
    "DOMStorage.clear",
    "Page.setDownloadBehavior",
    "Browser.close",
    "Browser.crash",
    "Storage.clearCookies",
    "Network.clearBrowserCookies",
    "Network.clearBrowserCache",
    "Browser.grantPermissions",
    "Browser.resetPermissions",
    "Browser.setPermission",
    "Browser.setDownloadBehavior",
    "Target.createTarget",
    "Target.closeTarget",
    "Target.attachToTarget",
    "Target.activateTarget"
  ])("refuses %s, which changes the state of the browser", (method) => {
    expect(() => checkCdpMethod(method)).toThrow(/not allowed/);
  });

  it.each([
    "Page.navigate",
    "Page.captureScreenshot",
    "Runtime.evaluate",
    "Network.enable",
    "Network.setCacheDisabled",
    "Fetch.enable",
    "DOM.getDocument",
    "Input.dispatchMouseEvent",
    "Emulation.setDeviceMetricsOverride",
    "Accessibility.getFullAXTree",
    "Log.enable",
    "Storage.getCookies",
    "Network.getCookies"
  ])("lets %s pass", (method) => {
    expect(() => checkCdpMethod(method)).not.toThrow();
  });
});
