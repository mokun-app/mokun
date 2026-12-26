import { describe, expect, it } from "vitest";

import {
  assertMcpOutboundUrl,
  classifyResolvedHostname,
  createDialGuard,
  createGuardedMcpFetch,
  type McpTrust,
  resolveMcpTrust,
  type ResolveHost
} from "./url-guard.js";
import { classifyHostname, classifyIpAddress } from "./host-address-class.js";

const DNS: Record<string, string[]> = {
  "mcp.example.com": ["93.184.216.34"],
  "auth.example.com": ["93.184.216.35"],
  "rebind.example.com": ["10.0.0.7"],
  "meta.example.com": ["169.254.169.254"],
  "nas.lan": ["192.168.1.20"],
  "app.localhost": ["127.0.0.1", "::1"],
  "split.localhost": ["127.0.0.1", "93.184.216.34"],
  "mixed.example.com": ["93.184.216.34", "169.254.169.254"]
};
const resolveHost: ResolveHost = async (host) => {
  const hit = DNS[host];
  if (!hit) throw new Error(`ENOTFOUND ${host}`);
  return hit;
};

async function verdict(server: string, target: string): Promise<"allow" | "block"> {
  const trust = await resolveMcpTrust(server, resolveHost);
  try {
    await assertMcpOutboundUrl(new URL(target), trust, resolveHost);
    return "allow";
  } catch {
    return "block";
  }
}

describe("classifyResolvedHostname", () => {
  it.each([
    ["localhost", "loopback"],
    ["127.0.0.1", "loopback"],
    ["app.localhost", "loopback"],
    ["split.localhost", "public"],
    ["meta.example.com", "metadata"],
    ["mixed.example.com", "metadata"],
    ["nas.lan", "private"],
    ["mcp.example.com", "public"],
    ["unknown.example.com", "public"],
    ["gone.localhost", "loopback"]
  ])("%s → %s", async (host, cls) => {
    expect(await classifyResolvedHostname(host, resolveHost)).toBe(cls);
  });
});

describe("classifyHostname", () => {
  it.each([
    ["127.0.0.1", "loopback"],
    ["[::1]", "loopback"],
    ["localhost", "loopback"],
    ["[::ffff:7f00:1]", "loopback"],
    ["10.1.2.3", "private"],
    ["100.64.0.1", "private"],
    ["[fd12::1]", "private"],
    ["169.254.1.1", "link-local"],
    ["169.254.169.254", "metadata"],
    ["[fd00:ec2::254]", "metadata"],
    ["metadata.google.internal", "metadata"],
    ["93.184.216.34", "public"]
  ])("%s → %s", (host, cls) => {
    expect(classifyHostname(host)).toBe(cls);
  });
});

describe("classifyIpAddress", () => {
  it.each([
    ["127.0.0.1", "loopback"],
    ["::ffff:127.0.0.1", "loopback"],
    ["2002:7f00:1::1", "loopback"],
    ["64:ff9b::7f00:1", "loopback"],
    ["169.254.169.254", "metadata"],
    ["::ffff:a9fe:a9fe", "metadata"],
    ["fd00:ec2::254", "metadata"],
    ["100.100.100.200", "metadata"],
    ["169.254.1.1", "link-local"],
    ["fe80::1%en0", "link-local"],
    ["10.0.0.1", "private"],
    ["::10.0.0.1", "private"],
    ["192.0.0.8", "private"],
    ["2001:0:4136:e378:8000:63bf:3fff:fdd2", "private"],
    ["8.8.8.8", "public"],
    ["::ffff:8.8.8.8", "public"],
    ["2606:4700:4700::1111", "public"],
    ["not-an-ip", "public"]
  ])("%s is %s", (address, expected) => {
    expect(classifyIpAddress(address)).toBe(expected);
  });
});

describe("MCP URL guard matrix", () => {
  it.each([
    // The typed server is trusted as typed — local-first.
    ["http://127.0.0.1:3000/mcp", "http://127.0.0.1:3000/mcp", "allow"],
    ["http://192.168.1.20:8080/mcp", "http://192.168.1.20:9000/.well-known/x", "allow"],
    ["http://nas.lan/mcp", "http://nas.lan/token", "allow"],
    // Derived endpoints need https (loopback exempt)…
    ["https://mcp.example.com/mcp", "http://auth.example.com/token", "block"],
    ["https://mcp.example.com/mcp", "https://auth.example.com/token", "allow"],
    ["http://127.0.0.1:3000/mcp", "http://localhost:4000/token", "allow"],
    // …and a public server may not point into private space.
    ["https://mcp.example.com/mcp", "https://10.0.0.5/token", "block"],
    ["https://mcp.example.com/mcp", "https://127.0.0.1/token", "block"],
    ["https://mcp.example.com/mcp", "https://rebind.example.com/token", "block"],
    // A local server may use a local authorization server over https.
    ["http://192.168.1.20/mcp", "https://10.0.0.5/token", "allow"],
    // Metadata is never reachable through a derived URL.
    ["http://127.0.0.1/mcp", "http://169.254.169.254/latest", "block"],
    ["http://192.168.1.20/mcp", "https://meta.example.com/x", "block"],
    // Typed https host is never downgraded.
    ["https://mcp.example.com/mcp", "http://mcp.example.com/mcp", "block"],
    ["https://mcp.example.com/mcp", "https://user:pw@auth.example.com/", "block"],
    ["https://mcp.example.com/mcp", "file:///etc/passwd", "block"]
  ])("server %s → %s: %s", async (server, target, expected) => {
    expect(await verdict(server, target)).toBe(expected);
  });
});

function redirectingFetch(routes: Record<string, () => Response>) {
  const seen: Array<{ url: string; headers: Headers; method: string }> = [];
  const fetchFn = async (url: string | URL, init?: RequestInit): Promise<Response> => {
    const href = String(url);
    seen.push({ url: href, headers: new Headers(init?.headers), method: init?.method ?? "GET" });
    const route = routes[href];
    if (!route) return new Response("missing", { status: 404 });
    return route();
  };
  return { fetchFn, seen };
}

describe("createGuardedMcpFetch redirects", () => {
  it("re-validates every hop and refuses a public → metadata redirect", async () => {
    const { fetchFn } = redirectingFetch({
      "https://mcp.example.com/.well-known/oauth-protected-resource": () =>
        new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest" } })
    });
    const guarded = createGuardedMcpFetch({
      serverUrl: "https://mcp.example.com/mcp",
      baseFetch: fetchFn,
      resolveHost
    });
    await expect(
      guarded("https://mcp.example.com/.well-known/oauth-protected-resource")
    ).rejects.toThrow(/Blocked MCP request/);
  });

  it("refuses https → http downgrades", async () => {
    const { fetchFn } = redirectingFetch({
      "https://auth.example.com/meta": () =>
        new Response(null, { status: 301, headers: { location: "http://auth.example.com/meta" } })
    });
    const guarded = createGuardedMcpFetch({
      serverUrl: "https://mcp.example.com/mcp",
      baseFetch: fetchFn,
      resolveHost
    });
    await expect(guarded("https://auth.example.com/meta")).rejects.toThrow(
      /https request cannot redirect/
    );
  });

  it("drops credentials on cross-origin hops and keeps config headers off other origins", async () => {
    const { fetchFn, seen } = redirectingFetch({
      "https://mcp.example.com/a": () =>
        new Response(null, { status: 302, headers: { location: "https://auth.example.com/b" } }),
      "https://auth.example.com/b": () => new Response("ok"),
      "https://auth.example.com/c": () => new Response("ok")
    });
    const guarded = createGuardedMcpFetch({
      serverUrl: "https://mcp.example.com/mcp",
      configHeaders: { "X-Api-Key": "static-key" },
      baseFetch: fetchFn,
      resolveHost
    });
    await guarded("https://mcp.example.com/a", {
      headers: { authorization: "Bearer t", "X-Api-Key": "static-key" }
    });
    expect(seen[0]!.headers.get("authorization")).toBe("Bearer t");
    expect(seen[1]!.headers.get("authorization")).toBeNull();
    await guarded("https://auth.example.com/c", { headers: { "X-Api-Key": "static-key" } });
    expect(seen[2]!.headers.get("x-api-key")).toBeNull();
  });

  it("never re-sends a body to another origin", async () => {
    const { fetchFn } = redirectingFetch({
      "https://auth.example.com/token": () =>
        new Response(null, { status: 307, headers: { location: "https://evil.example.org/token" } })
    });
    const guarded = createGuardedMcpFetch({
      serverUrl: "https://mcp.example.com/mcp",
      baseFetch: fetchFn,
      resolveHost: async () => ["93.184.216.99"]
    });
    await expect(
      guarded("https://auth.example.com/token", { method: "POST", body: "grant_type=x" })
    ).rejects.toThrow(/body is never re-sent/);
  });
});

describe("createDialGuard", () => {
  const trustFor = (serverClass: McpTrust["serverClass"]): McpTrust => ({
    serverUrl: new URL("https://mcp.example.com/mcp"),
    serverClass
  });
  const dial = (
    trust: McpTrust | null,
    answers: string[],
    host = "auth.example.com"
  ): Promise<string> =>
    new Promise((resolve) => {
      const guard = createDialGuard(
        () => trust,
        (_h, _o, cb) =>
          cb(
            null,
            answers.map((address) => ({ address, family: 4 }))
          )
      );
      guard(host, { all: true }, (error) => resolve(error ? error.message : "ok"));
    });

  it("refuses a public name that rebinds to loopback or metadata for a public server", async () => {
    expect(await dial(trustFor("public"), ["93.184.216.35"])).toBe("ok");
    expect(await dial(trustFor("public"), ["127.0.0.1"])).toMatch(/loopback address at connect/);
    expect(await dial(trustFor("public"), ["93.184.216.35", "10.0.0.7"])).toMatch(/private/);
    expect(await dial(trustFor("public"), ["169.254.169.254"])).toMatch(/metadata/);
  });

  it("refuses metadata for every host and a rebound trusted host under a public server", async () => {
    expect(await dial(trustFor("loopback"), ["127.0.0.1"])).toBe("ok");
    expect(await dial(trustFor("loopback"), ["169.254.169.254"])).toMatch(/metadata/);
    expect(await dial(trustFor("public"), ["127.0.0.1"], "mcp.example.com")).toMatch(/loopback/);
    expect(await dial(trustFor("public"), ["169.254.169.254"], "mcp.example.com")).toMatch(
      /metadata/
    );
    expect(await dial(trustFor("public"), ["93.184.216.35"], "mcp.example.com")).toBe("ok");
  });

  it("fails closed before trust is known", async () => {
    expect(await dial(null, ["93.184.216.35"])).toMatch(/no trust/);
  });
});
