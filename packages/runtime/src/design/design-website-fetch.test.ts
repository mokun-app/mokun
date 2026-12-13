import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DesignRefusalError, refuse } from "./design-error.js";
import {
  admitWebsiteUrl,
  createPublicWebsiteGuard,
  fetchCapped,
  type WebsiteGuard
} from "./design-website-fetch.js";

const guard = createPublicWebsiteGuard(async (host) =>
  host === "intranet.example"
    ? ["10.1.2.3"]
    : host === "rebind.example"
      ? ["93.184.216.34", "127.0.0.1"]
      : host === "meta.example"
        ? ["169.254.169.254"]
        : ["93.184.216.34"]
);

describe("website address admission", () => {
  it.each([
    ["not an address", "url_invalid"],
    ["", "url_invalid"],
    ["ftp://files.example/brand", "url_invalid"],
    ["javascript:alert(1)", "url_invalid"],
    ["file:///etc/passwd", "url_invalid"],
    ["http://brand.example/", "url_invalid"],
    ["https://user:secret@brand.example/", "url_invalid"],
    ["https://brand.example:8443/", "url_invalid"],
    ["https://127.0.0.1/", "url_refused"],
    ["https://127.1/", "url_refused"],
    ["https://2130706433/", "url_refused"],
    ["https://0x7f.0.0.1/", "url_refused"],
    ["https://[::1]/", "url_refused"],
    ["https://[::ffff:127.0.0.1]/", "url_refused"],
    ["https://localhost/", "url_refused"],
    ["https://10.0.0.5/", "url_refused"],
    ["https://172.16.4.4/", "url_refused"],
    ["https://192.168.1.20/", "url_refused"],
    ["https://100.64.0.9/", "url_refused"],
    ["https://169.254.169.254/latest/meta-data", "url_refused"],
    ["https://metadata.google.internal/", "url_refused"],
    ["https://[fd00:ec2::254]/", "url_refused"],
    ["https://[fe80::1]/", "url_refused"],
    ["https://intranet.example/", "url_refused"],
    ["https://rebind.example/", "url_refused"],
    ["https://meta.example/", "url_refused"]
  ])("refuses %j as %s", async (input, code) => {
    const result = await admitWebsiteUrl(input, guard);
    expect(result).toMatchObject({ ok: false, code });
  });

  it("admits a public https address and drops the fragment", async () => {
    const result = await admitWebsiteUrl("  https://Brand.example/about?x=1#team ", guard);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.url.href).toBe("https://brand.example/about?x=1");
    expect(await admitWebsiteUrl("https://93.184.216.34/", guard)).toMatchObject({ ok: true });
  });
});

describe("fetchCapped", () => {
  let site: Server;
  let other: Server;
  let origin = "";
  let otherOrigin = "";
  let admitSite: WebsiteGuard;

  beforeAll(async () => {
    other = createServer((_request, response) => response.end("secret"));
    await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", resolve));
    otherOrigin = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;
    site = createServer((request, response) => {
      if (request.url === "/hop") {
        response.writeHead(302, { location: "/final" }).end();
      } else if (request.url === "/final") {
        response.setHeader("content-type", "text/css; charset=utf-8");
        response.end("a{color:red}");
      } else if (request.url === "/out") {
        response.writeHead(302, { location: `${otherOrigin}/x` }).end();
      } else if (request.url === "/big") {
        response.end("x".repeat(5000));
      } else if (request.url === "/loop") {
        response.writeHead(302, { location: "/loop" }).end();
      } else {
        response.statusCode = 404;
        response.end("missing");
      }
    });
    await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
    admitSite = { admit: async (url) => (url.origin === origin ? null : refuse("url_refused")) };
  });

  afterAll(async () => {
    await Promise.all([site, other].map((s) => new Promise((r) => s.close(() => r(null)))));
  });

  const options = (maxBytes = 1000) => ({ guard: admitSite, maxBytes, timeoutMs: 5000 });

  it("follows redirects by hand and reports the final address and type", async () => {
    const response = await fetchCapped(new URL(`${origin}/hop`), options());
    expect(response?.url.href).toBe(`${origin}/final`);
    expect(response?.contentType).toBe("text/css");
    expect(response?.body.toString()).toBe("a{color:red}");
  });

  it("refuses a redirect hop the guard does not admit, without fetching it", async () => {
    await expect(fetchCapped(new URL(`${origin}/out`), options())).rejects.toBeInstanceOf(
      DesignRefusalError
    );
  });

  it("returns null past the byte cap and throws on HTTP errors and redirect loops", async () => {
    expect(await fetchCapped(new URL(`${origin}/big`), options(1000))).toBeNull();
    await expect(fetchCapped(new URL(`${origin}/nope`), options())).rejects.toThrow("HTTP 404");
    await expect(fetchCapped(new URL(`${origin}/loop`), options())).rejects.toThrow(
      "too many redirects"
    );
  });
});
