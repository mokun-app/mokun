import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import type { Route } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  captureRequestPolicy,
  createRenderNetwork,
  renderNetworkCacheSize,
  resetRenderNetworkState,
  viewerRequestPolicy
} from "./render-network.js";
import { opClass, resolveDeadline } from "../../utils/learned-deadline.js";

interface Fulfilled {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}
interface Settled {
  fulfilled?: Fulfilled;
  aborted?: string;
}

function fakeRoute(
  url: string,
  extra: { headers?: Record<string, string>; method?: string; type?: string } = {}
): { route: Route; settled: Settled } {
  const settled: Settled = {};
  const route = {
    request: () => ({
      url: () => url,
      method: () => extra.method ?? "GET",
      resourceType: () => extra.type ?? "script",
      headers: () => extra.headers ?? { accept: "*/*" }
    }),
    fulfill: async (response: Fulfilled) => {
      settled.fulfilled = response;
    },
    abort: async (reason?: string) => {
      settled.aborted = reason ?? "failed";
    }
  } as unknown as Route;
  return { route, settled };
}

describe("viewerRequestPolicy", () => {
  it("admits library hosts on the default port only, without credentials", () => {
    const ask = (url: string) => viewerRequestPolicy(new URL(url), "script");
    expect(ask("https://cdn.jsdelivr.net/npm/x@1/x.js")).toBe(true);
    expect(ask("https://cdn.jsdelivr.net:443/npm/x@1/x.js")).toBe(true);
    expect(ask("https://cdn.jsdelivr.net:8443/npm/x@1/x.js")).toBe(false);
    expect(ask("https://user:secret@cdn.jsdelivr.net/npm/x@1/x.js")).toBe(false);
    expect(ask("http://cdn.jsdelivr.net/npm/x@1/x.js")).toBe(false);
  });
});

describe("captureRequestPolicy shared hosts", () => {
  it("asks the guard about host and port, once per host:port", async () => {
    const sharedHost = vi.fn(async (host: string) => host === "fonts.brand-cdn.example");
    const policy = captureRequestPolicy({ pageOrigin: "https://brand.example", sharedHost });
    const ask = (url: string) => Promise.resolve(policy(new URL(url), "font"));
    expect(await ask("https://fonts.brand-cdn.example/a.woff2")).toBe(true);
    expect(await ask("https://fonts.brand-cdn.example:8443/a.woff2")).toBe(false);
    expect(await ask("https://fonts.brand-cdn.example:8443/b.woff2")).toBe(false);
    expect(sharedHost.mock.calls.map(([host]) => host)).toEqual([
      "fonts.brand-cdn.example",
      "fonts.brand-cdn.example:8443"
    ]);
  });
});

describe("render network fetching", () => {
  let server: Server;
  let origin = "";
  const seen: Array<{ url: string; headers: IncomingMessage["headers"] }> = [];
  const countOf = (path: string) => seen.filter((entry) => entry.url === path).length;
  const allow = (url: URL) => url.origin === origin;

  beforeAll(async () => {
    server = createServer((request, response) => {
      const url = request.url ?? "";
      seen.push({ url, headers: request.headers });
      if (url.startsWith("/slow")) {
        setTimeout(() => response.end("slow body"), 150);
      } else if (url === "/reset") {
        request.socket.destroy();
      } else if (url === "/missing") {
        response.statusCode = 404;
        response.end("missing");
      } else if (url === "/cookie") {
        response.setHeader("set-cookie", "track=1");
        response.setHeader("content-type", "text/css");
        response.end("a{}");
      } else {
        response.setHeader("content-type", "text/javascript");
        response.end("window.ok = 1;");
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    seen.length = 0;
    resetRenderNetworkState();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shares one download between concurrent requests and counts its bytes once", async () => {
    const network = createRenderNetwork(allow);
    const requests = Array.from({ length: 4 }, () => fakeRoute(`${origin}/slow-lib.js`));
    await Promise.all(requests.map(({ route }) => network.handle(route)));
    expect(countOf("/slow-lib.js")).toBe(1);
    for (const { settled } of requests)
      expect(settled.fulfilled?.body.toString()).toBe("slow body");
    expect(renderNetworkCacheSize()).toEqual({ entries: 1, bytes: "slow body".length });
  });

  it("hands a host-side caller the body the policy admits for a resource type, sending the page's headers", async () => {
    const network = createRenderNetwork((url, type) => url.origin === origin && type === "font");
    expect(
      (
        await network.fetchAdmitted(`${origin}/font.woff2`, "font", { "user-agent": "Pane/1" })
      )?.toString()
    ).toBe("window.ok = 1;");
    expect(seen.at(-1)?.headers["user-agent"]).toBe("Pane/1");
    expect(await network.fetchAdmitted(`${origin}/font.woff2`, "script")).toBeNull();
    expect(await network.fetchAdmitted(`${origin}/missing`, "font")).toBeNull();
    expect(await network.fetchAdmitted("not a url", "font")).toBeNull();
  });

  it("teaches the library-fetch class how long a finished download took", async () => {
    const bounds = { floorMs: 8_000, ceilingMs: 30_000, priorMs: 8_000 };
    const before = resolveDeadline(opClass("fetch", "render-library"), bounds).samples;
    await createRenderNetwork(allow).handle(fakeRoute(`${origin}/learned-lib.js`).route);
    expect(resolveDeadline(opClass("fetch", "render-library"), bounds).samples).toBe(before + 1);
  });

  it("serves a cached body until it expires, then fetches once more without double counting", async () => {
    const network = createRenderNetwork(allow);
    const now = Date.now();
    await network.handle(fakeRoute(`${origin}/lib.js`).route);
    await network.handle(fakeRoute(`${origin}/lib.js`).route);
    expect(countOf("/lib.js")).toBe(1);
    vi.spyOn(Date, "now").mockReturnValue(now + 11 * 60_000);
    const { route, settled } = fakeRoute(`${origin}/lib.js`);
    await network.handle(route);
    expect(countOf("/lib.js")).toBe(2);
    expect(settled.fulfilled?.status).toBe(200);
    expect(renderNetworkCacheSize()).toEqual({ entries: 1, bytes: "window.ok = 1;".length });
  });

  it("keeps a private store for a live capture, shared with no other render", async () => {
    await createRenderNetwork(allow, { shared: false }).handle(fakeRoute(`${origin}/lib.js`).route);
    await createRenderNetwork(allow, { shared: false }).handle(fakeRoute(`${origin}/lib.js`).route);
    expect(countOf("/lib.js")).toBe(2);
    expect(renderNetworkCacheSize().entries).toBe(0);
    await createRenderNetwork(allow).handle(fakeRoute(`${origin}/lib.js`).route);
    expect(countOf("/lib.js")).toBe(3);
  });

  it("skips a host only after a failed connection, never after an HTTP error", async () => {
    const network = createRenderNetwork(allow);
    const missing = fakeRoute(`${origin}/missing`);
    await network.handle(missing.route);
    expect(missing.settled.fulfilled?.status).toBe(404);
    const fine = fakeRoute(`${origin}/after-404.js`);
    await network.handle(fine.route);
    expect(fine.settled.fulfilled?.status).toBe(200);

    const reset = fakeRoute(`${origin}/reset`);
    await network.handle(reset.route);
    expect(reset.settled.aborted).toBe("failed");
    const skipped = fakeRoute(`${origin}/after-reset.js`);
    await network.handle(skipped.route);
    expect(skipped.settled.aborted).toBe("failed");
    expect(countOf("/after-reset.js")).toBe(0);
    expect(network.report().failed).toEqual([
      `${origin}/missing (HTTP 404)`,
      `${origin}/reset`,
      `${origin}/after-reset.js`
    ]);
  });

  it("sends no credentials and hands the page no cookies", async () => {
    const network = createRenderNetwork(allow);
    const { route, settled } = fakeRoute(`${origin}/cookie`, {
      headers: {
        accept: "text/css",
        cookie: "session=1",
        authorization: "Bearer x",
        "accept-language": "de"
      },
      type: "stylesheet"
    });
    await network.handle(route);
    const request = seen.find((entry) => entry.url === "/cookie")!;
    expect(request.headers.cookie).toBeUndefined();
    expect(request.headers.authorization).toBeUndefined();
    expect(request.headers["accept-language"]).toBe("de");
    expect(settled.fulfilled?.headers["set-cookie"]).toBeUndefined();
    expect(settled.fulfilled?.headers["content-type"]).toBe("text/css");
  });

  it("blocks and names a request the policy refuses, and any non-GET", async () => {
    const network = createRenderNetwork(allow);
    const post = fakeRoute(`${origin}/lib.js`, { method: "POST", type: "fetch" });
    await network.handle(post.route);
    const other = fakeRoute("https://tracker.example/x.png", { type: "image" });
    await network.handle(other.route);
    expect(post.settled.aborted).toBe("blockedbyclient");
    expect(other.settled.aborted).toBe("blockedbyclient");
    expect(network.report().blocked).toEqual([
      `${new URL(origin).host} (fetch)`,
      "tracker.example (image)"
    ]);
    expect(seen).toEqual([]);
  });
});

describe("files the page asks for beside itself", () => {
  it("lists a missing file by its page-relative path, deduped and capped, never as a policy block", () => {
    const network = createRenderNetwork(() => false);
    network.noteUnavailable({ unavailable: "vendor/clip/lib/util.js", why: "missing" }, "script");
    network.noteUnavailable({ unavailable: "vendor/clip/lib/util.js", why: "missing" }, "script");
    network.noteUnavailable({ unavailable: "img/hero.png", why: "missing" }, "image");
    for (let n = 0; n < 20; n += 1) {
      network.noteUnavailable({ unavailable: `extra/${n}.css`, why: "missing" }, "stylesheet");
    }
    const report = network.report();
    expect(report.missing.slice(0, 2)).toEqual([
      "vendor/clip/lib/util.js (script)",
      "img/hero.png (image)"
    ]);
    expect(report.missing).toHaveLength(12);
    expect(report.blocked).toEqual([]);
    expect(report.failed).toEqual([]);
  });

  it("reports an existing file of a type the render does not serve as not served, not as missing", () => {
    const network = createRenderNetwork(() => false);
    network.noteUnavailable({ unavailable: "data/export.bin", why: "type" }, "media");
    expect(network.report()).toEqual({
      blocked: [],
      failed: ["data/export.bin (file type not served)"],
      missing: []
    });
  });
});
