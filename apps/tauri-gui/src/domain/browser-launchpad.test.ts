import { describe, expect, it } from "vitest";
import {
  displayAddress,
  launchpadIsEmpty,
  pathOfUrl,
  readBrowserLaunchpad,
  readRecentPages,
  readStartScriptAnswer,
  scriptIsServing,
  serverBadgeFor,
  type LaunchpadServerView
} from "./browser-launchpad.js";

const web: LaunchpadServerView = {
  url: "http://localhost:5173/",
  port: 5173,
  taskId: "t1",
  command: "vite",
  startedAt: 1,
  scriptName: "web"
};

describe("readBrowserLaunchpad", () => {
  it("decodes servers, scripts and recent pages and drops malformed rows", () => {
    const view = readBrowserLaunchpad({
      success: true,
      servers: [{ ...web }, { url: "", port: 1 }, { url: "http://x", port: 70000 }, 4],
      scripts: [
        { name: "docs", command: "npm run docs", script: "astro dev", port: 4321 },
        { command: "no name" }
      ],
      recent: [{ url: "https://example.com/", title: "Example", at: 5 }, { title: "no url" }]
    });
    expect(view?.servers).toEqual([web]);
    expect(view?.scripts).toEqual([
      { name: "docs", command: "npm run docs", script: "astro dev", port: 4321 }
    ]);
    expect(view?.recent).toEqual([{ url: "https://example.com/", title: "Example", at: 5 }]);
  });

  it("is null for a refused or foreign answer", () => {
    expect(readBrowserLaunchpad({ success: false })).toBeNull();
    expect(readBrowserLaunchpad("nope")).toBeNull();
  });

  it("tolerates missing lists", () => {
    const view = readBrowserLaunchpad({ success: true });
    expect(view && launchpadIsEmpty(view)).toBe(true);
  });
});

describe("start script and recent pages answers", () => {
  it("reads the start answer with the runtime's reason or a fallback", () => {
    expect(readStartScriptAnswer({ success: true, alreadyRunning: true }, "x")).toEqual({
      ok: true,
      alreadyRunning: true
    });
    expect(readStartScriptAnswer({ success: false, error: "No such script" }, "x")).toEqual({
      ok: false,
      reason: "No such script"
    });
    expect(readStartScriptAnswer(undefined, "fallback")).toEqual({
      ok: false,
      reason: "fallback"
    });
  });

  it("reads recent pages with the persisted flag", () => {
    expect(
      readRecentPages({
        success: true,
        persisted: false,
        pages: [{ url: "http://localhost:3000/", title: "", at: 2 }]
      })
    ).toEqual({ persisted: false, pages: [{ url: "http://localhost:3000/", title: "", at: 2 }] });
    expect(readRecentPages({ success: false })).toBeNull();
  });
});

describe("scriptIsServing", () => {
  const script = { name: "web", command: "npm run web", script: "vite" };
  it("finds the script's server by name or declared port", () => {
    expect(scriptIsServing(script, [web])).toBe(true);
    expect(
      scriptIsServing({ ...script, name: "x", port: 5173 }, [{ ...web, scriptName: "y" }])
    ).toBe(true);
    expect(scriptIsServing({ ...script, name: "x", port: 9 }, [web])).toBe(false);
  });
  it("counts a running task as done when no port is declared", () => {
    expect(scriptIsServing({ ...script, name: "lint", taskId: "t9" }, [])).toBe(true);
    expect(scriptIsServing({ ...script, name: "lint" }, [])).toBe(false);
  });
});

describe("serverBadgeFor", () => {
  it("names the script and port for a page of the server, across loopback spellings", () => {
    expect(serverBadgeFor("http://localhost:5173/login", [web])).toBe("web :5173");
    expect(serverBadgeFor("http://127.0.0.1:5173/", [web])).toBe("web :5173");
  });
  it("shows only the port when no script started it", () => {
    const bare: LaunchpadServerView = {
      url: web.url,
      port: 5173,
      taskId: "t2",
      command: "vite",
      startedAt: 1
    };
    expect(serverBadgeFor("http://localhost:5173/", [bare])).toBe(":5173");
  });
  it("is null for other ports, hosts and unparsable addresses", () => {
    expect(serverBadgeFor("http://localhost:3000/", [web])).toBeNull();
    expect(serverBadgeFor("https://example.com:5173/", [web])).toBeNull();
    expect(serverBadgeFor("not a url", [web])).toBeNull();
    expect(serverBadgeFor("http://localhost:5173/", [])).toBeNull();
  });
});

describe("address display", () => {
  it("cuts the origin for the badge and the scheme for rows", () => {
    expect(pathOfUrl("http://localhost:5173/login?next=/a#x")).toBe("/login?next=/a#x");
    expect(displayAddress("http://localhost:3011/")).toBe("localhost:3011");
    expect(displayAddress("https://example.com/docs?q=1")).toBe("example.com/docs?q=1");
    expect(displayAddress("file:///tmp/a.html")).toBe("file:///tmp/a.html");
  });
});
