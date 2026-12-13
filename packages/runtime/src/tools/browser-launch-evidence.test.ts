import { describe, expect, it } from "vitest";
import { projectToolCallTransitions } from "../agent/tool-call-record.js";
import {
  finishedCallLaunchedBrowser,
  launchesBrowserEveryCall
} from "./browser-launch-evidence.js";

describe("browser launch evidence", () => {
  it("flags tools that start a browser on every call", () => {
    expect(launchesBrowserEveryCall("workspace_browser_verify")).toBe(true);
    expect(launchesBrowserEveryCall("mcp_playwright_browser_navigate")).toBe(true);
    expect(launchesBrowserEveryCall("web_fetch")).toBe(false);
    expect(launchesBrowserEveryCall("workspace_read")).toBe(false);
  });

  it("flags a result when the rendering tier ran or an always-launching tool was blocked", () => {
    expect(
      finishedCallLaunchedBrowser("web_fetch", "[engine: donsetch tier=ghost-dom]\nbody")
    ).toBe(true);
    expect(
      finishedCallLaunchedBrowser("web_fetch", "[engine: donsetch tier=2 quality=0.9]\nbody")
    ).toBe(true);
    expect(finishedCallLaunchedBrowser("workspace_browser_verify", "spawn EPERM")).toBe(true);
    expect(finishedCallLaunchedBrowser("deep_research", "[engine: donsetch tier=2]\nx")).toBe(true);
    expect(finishedCallLaunchedBrowser("web_fetch", "[engine: donsetch tier=1]\nbody")).toBe(false);
    expect(finishedCallLaunchedBrowser("web_fetch", "Error: HTTP 404: Not Found")).toBe(false);
    expect(finishedCallLaunchedBrowser("workspace_read", "spawn EPERM")).toBe(false);
  });

  it("stamps the tool-call record at creation and at finish", () => {
    const records = projectToolCallTransitions([
      { type: "created", id: "a", toolName: "browser_navigate", arguments: "{}", at: 1 },
      { type: "created", id: "b", toolName: "web_fetch", arguments: "{}", at: 2 },
      { type: "finished", id: "b", result: "[engine: donsetch tier=ghost-dom]\nx", at: 3 },
      { type: "created", id: "c", toolName: "web_fetch", arguments: "{}", at: 4 },
      { type: "finished", id: "c", result: "plain page", at: 5 }
    ]);
    expect(records.map((r) => r.launchedBrowser)).toEqual([true, true, undefined]);
  });
});
