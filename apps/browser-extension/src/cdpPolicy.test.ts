import ts from "typescript";
import { describe, expect, it } from "vitest";
import { checkCdpMethod } from "./cdpPolicy";
import { contract } from "./test/contract";
import { stringsIn } from "./test/sourceStrings";

describe("checkCdpMethod", () => {
  it.each(contract.refusedCdpMethods)(
    "refuses %s, which changes the state of the browser",
    (method) => {
      expect(() => checkCdpMethod(method)).toThrow(/not allowed/);
    }
  );

  // A method that the extension refuses beyond the contract's list would be drift too.
  it("refuses no method that the contract does not name", () => {
    const listed = stringsIn("cdpPolicy.ts", ts.isArrayLiteralExpression);
    expect(listed.sort()).toEqual([...contract.refusedCdpMethods].sort());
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
