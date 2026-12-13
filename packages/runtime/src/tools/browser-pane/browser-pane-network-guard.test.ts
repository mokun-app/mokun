import { afterEach, describe, expect, it, vi } from "vitest";
import type { Route } from "playwright";

import { BrowserPaneNetworkGuard } from "./browser-pane-network-guard.js";

const dns: Record<string, string[]> = {
  "intranet.example.test": ["10.0.0.7"],
  "rebind.example.test": ["93.184.216.34", "192.168.1.5"],
  "meta.example.test": ["169.254.169.254"],
  "www.example.test": ["93.184.216.34"]
};
const resolveHost = async (host: string): Promise<string[]> => dns[host] ?? ["93.184.216.34"];

/** `pageUrl` is the frame that makes the request; none: a request that has no frame (a worker's). */
function fakeRoute(url: string, navigation = true, pageUrl?: string) {
  return {
    request: () => ({
      url: () => url,
      isNavigationRequest: () => navigation,
      ...(pageUrl === undefined
        ? {}
        : {
            frame: () => ({ url: () => pageUrl, parentFrame: () => (navigation ? null : {}) })
          })
    }),
    abort: vi.fn(async () => undefined),
    fallback: vi.fn(async () => undefined)
  };
}

describe("BrowserPaneNetworkGuard", () => {
  it("trusts a private host the user approved for the agent, and keeps redirects and metadata out", async () => {
    const guard = new BrowserPaneNetworkGuard(resolveHost);
    expect(await guard.trustApprovedPrivateUrl("https://intranet.example.test/")).toBeUndefined();
    expect((await guard.admit("https://intranet.example.test/admin")).ok).toBe(true);
    expect((await guard.admit("http://192.168.0.1/")).ok).toBe(false);
    expect(await guard.trustApprovedPrivateUrl("https://meta.example.test/")).toMatch(/metadata/);
    expect((await guard.admit("https://meta.example.test/")).ok).toBe(false);
    expect(await guard.trustApprovedPrivateUrl("http://169.254.169.254/")).toMatch(/not allowed/);
  });

  it("refuses a public-looking name that resolves into private or metadata space", async () => {
    const guard = new BrowserPaneNetworkGuard(resolveHost);
    for (const url of [
      "https://intranet.example.test/admin",
      "https://rebind.example.test/",
      "https://meta.example.test/latest/meta-data",
      "http://169.254.169.254/latest",
      "http://192.168.0.1/"
    ]) {
      expect((await guard.admit(url)).ok, url).toBe(false);
    }
    expect((await guard.admit("https://www.example.test/")).ok).toBe(true);
    expect((await guard.admit("http://localhost:3000/")).ok).toBe(true);
  });

  it("judges every hop of the route: a redirect into private space is aborted", async () => {
    const guard = new BrowserPaneNetworkGuard(resolveHost);
    let handler: (route: Route) => Promise<void> = async () => undefined;
    await guard.install({
      on: () => undefined,
      route: async (_pattern: string, fn: (route: Route) => Promise<void>) => {
        handler = fn;
      }
    } as never);

    const first = fakeRoute("https://www.example.test/start");
    await handler(first as unknown as Route);
    expect(first.fallback).toHaveBeenCalled();

    const hop = fakeRoute("https://intranet.example.test/secret");
    await handler(hop as unknown as Route);
    expect(hop.abort).toHaveBeenCalledWith("blockedbyclient");
    expect(hop.fallback).not.toHaveBeenCalled();
    expect(guard.takeRefusal()).toMatch(/private-network/);
    expect(guard.takeRefusal()).toBeUndefined();

    const subresource = fakeRoute("http://10.1.2.3/pixel.png", false);
    await handler(subresource as unknown as Route);
    expect(subresource.abort).toHaveBeenCalled();
    expect(guard.takeRefusal()).toBeUndefined();
  });

  it("lets the user open a LAN host they typed, until the browser closes", async () => {
    const guard = new BrowserPaneNetworkGuard(resolveHost);
    guard.trustUrl("http://intranet.example.test/");
    expect((await guard.admit("http://intranet.example.test/app.js")).ok).toBe(true);
    guard.reset();
    expect((await guard.admit("http://intranet.example.test/")).ok).toBe(false);
  });
});

type RouteHandler = (route: Route) => Promise<void>;

async function installed(guard: BrowserPaneNetworkGuard, extra: Record<string, unknown> = {}) {
  const listeners: Record<string, (arg: never) => unknown> = {};
  let handler: RouteHandler = async () => undefined;
  await guard.install({
    on: (event: string, fn: (arg: never) => unknown) => {
      listeners[event] = fn;
    },
    route: async (_pattern: string, fn: RouteHandler) => {
      handler = fn;
    },
    ...extra
  } as never);
  const run = async (route: ReturnType<typeof fakeRoute>) => {
    await handler(route as unknown as Route);
    return route;
  };
  return { run, listeners };
}

describe("BrowserPaneNetworkGuard and loopback", () => {
  const loopbackDns = async (host: string): Promise<string[]> =>
    host === "sneaky.example.test" ? ["127.0.0.1"] : resolveHost(host);

  it("lets only a local or typed page reach a local service", async () => {
    const guard = new BrowserPaneNetworkGuard(loopbackDns);
    guard.trustUrl("https://typed.example.test/");
    const { run } = await installed(guard);
    const target = "http://127.0.0.1:8080/api";
    const from = async (page?: string) => run(fakeRoute(target, false, page));

    expect((await from("https://www.example.test/")).abort).toHaveBeenCalled();
    expect((await from("about:blank")).abort).toHaveBeenCalled();
    expect((await from()).abort).toHaveBeenCalled();
    expect((await from("http://localhost:3000/app")).fallback).toHaveBeenCalled();
    expect((await from("file:///work/page.html")).fallback).toHaveBeenCalled();
    expect((await from("https://typed.example.test/x")).fallback).toHaveBeenCalled();
  });

  it("keeps a worker's public request open while its loopback request fails closed", async () => {
    const { run } = await installed(new BrowserPaneNetworkGuard(loopbackDns));
    expect(
      (await run(fakeRoute("https://www.example.test/a.js", false))).fallback
    ).toHaveBeenCalled();
  });

  it("opens a loopback origin for a top-level navigation only after the user or agent opened it", async () => {
    const guard = new BrowserPaneNetworkGuard(loopbackDns);
    const { run } = await installed(guard);
    const navigate = async () =>
      run(fakeRoute("http://127.0.0.1:5173/", true, "https://www.example.test/"));

    expect((await navigate()).abort).toHaveBeenCalled();
    expect(await guard.admitNavigation("http://127.0.0.1:5173/", "agent")).toBeUndefined();
    expect((await navigate()).fallback).toHaveBeenCalled();
    expect(
      (await run(fakeRoute("http://127.0.0.1:9999/", true, "https://www.example.test/"))).abort
    ).toHaveBeenCalled();
  });

  it("refuses a public name that resolves to loopback unless the user typed it", async () => {
    const guard = new BrowserPaneNetworkGuard(loopbackDns);
    expect((await guard.admit("https://sneaky.example.test/")).ok).toBe(false);
    expect(await guard.admitNavigation("https://sneaky.example.test/", "agent")).toMatch(
      /loopback/
    );
    guard.trustUrl("https://sneaky.example.test/");
    expect((await guard.admit("https://sneaky.example.test/")).ok).toBe(true);
  });
});

describe("BrowserPaneNetworkGuard and DNS answers", () => {
  afterEach(() => vi.useRealTimers());

  it("asks again after the verdict expired, so a name that moved is caught", async () => {
    vi.useFakeTimers();
    let address = "93.184.216.34";
    const lookups: string[] = [];
    const guard = new BrowserPaneNetworkGuard(async (host) => {
      lookups.push(host);
      return [address];
    });
    expect((await guard.admit("https://moving.example.test/")).ok).toBe(true);
    address = "192.168.1.5";
    expect((await guard.admit("https://moving.example.test/")).ok).toBe(true);
    expect(lookups).toHaveLength(1);
    vi.advanceTimersByTime(60_000);
    expect((await guard.admit("https://moving.example.test/")).ok).toBe(false);
    expect(lookups).toHaveLength(2);
  });

  it("does not keep a pass that came from a failed lookup", async () => {
    let failing = true;
    const guard = new BrowserPaneNetworkGuard(async () => {
      if (failing) throw new Error("ESERVFAIL");
      return ["10.0.0.9"];
    });
    expect((await guard.admit("https://flaky.example.test/")).ok).toBe(true);
    failing = false;
    expect((await guard.admit("https://flaky.example.test/")).ok).toBe(false);
  });
});

describe("BrowserPaneNetworkGuard and the answering address", () => {
  const response = (url: string, ipAddress: string, goto = vi.fn(async () => null)) => ({
    url: () => url,
    serverAddr: async () => ({ ipAddress, port: 443 }),
    request: () => ({ isNavigationRequest: () => true }),
    frame: () => ({ page: () => ({ goto }) }),
    goto
  });

  it("refuses a host that answered from a private address its fresh lookup also gives, and stops its page", async () => {
    const lookups = [["93.184.216.34"], ["192.168.1.5"]];
    const guard = new BrowserPaneNetworkGuard(async () => lookups.shift() ?? ["192.168.1.5"]);
    expect((await guard.admit("https://www.example.test/")).ok).toBe(true);
    const { listeners } = await installed(guard);
    const seen = response("https://www.example.test/", "192.168.1.5");
    await listeners.response!(seen as never);
    await vi.waitFor(() => expect(seen.goto).toHaveBeenCalledWith("about:blank"));
    expect((await guard.admit("https://www.example.test/other")).ok).toBe(false);
    expect(guard.takeRefusal()).toMatch(/answered from/);
  });

  it("treats a peer that DNS never gives as a forward proxy and refuses nothing", async () => {
    const guard = new BrowserPaneNetworkGuard(resolveHost);
    const { listeners } = await installed(guard);
    for (const proxy of ["127.0.0.1", "10.0.0.2"]) {
      const seen = response("https://www.example.test/", proxy);
      await listeners.response!(seen as never);
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(seen.goto, proxy).not.toHaveBeenCalled();
    }
    expect((await guard.admit("https://www.example.test/")).ok).toBe(true);
  });

  it("accepts a public answer, a loopback answer for a loopback name and any answer for a typed host", async () => {
    const guard = new BrowserPaneNetworkGuard(resolveHost);
    guard.trustUrl("http://router.example.test/");
    const { listeners } = await installed(guard);
    for (const [url, ip] of [
      ["https://www.example.test/", "93.184.216.34"],
      ["http://localhost:3000/", "127.0.0.1"],
      ["http://router.example.test/", "192.168.1.1"]
    ] as const) {
      const seen = response(url, ip);
      await listeners.response!(seen as never);
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(seen.goto, url).not.toHaveBeenCalled();
    }
  });
});

describe("BrowserPaneNetworkGuard and local-network access", () => {
  it("grants it to a typed host that is on the local network, not to a typed public site", async () => {
    const grantPermissions = vi.fn(async () => undefined);
    const guard = new BrowserPaneNetworkGuard(resolveHost);
    guard.trustUrl("https://intranet.example.test/");
    guard.trustUrl("https://www.example.test/");
    guard.trustUrl("http://192.168.1.1/");
    const { run } = await installed(guard, { grantPermissions });
    for (const url of [
      "https://www.example.test/",
      "https://intranet.example.test/",
      "http://192.168.1.1/"
    ]) {
      await run(fakeRoute(url, false, url));
    }
    const origins = grantPermissions.mock.calls.map((call) => (call as unknown[])[1]);
    expect(origins).toEqual([
      { origin: "https://intranet.example.test" },
      { origin: "http://192.168.1.1" }
    ]);
  });
});
