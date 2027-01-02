import { execFile } from "node:child_process";
import http from "node:http";
import net from "node:net";
import { PACKAGE_DOWNLOADS } from "./network-policy.js";
import { afterEach, describe, expect, it } from "vitest";

import { buildSeatbeltProfile } from "./profile-generator.js";
import {
  boundUpstreamConnect,
  grantedLookup,
  isReachableUpstreamHost,
  registryLookup,
  createRegistryProxy,
  ensureRegistryProxy,
  isRegistryHostAllowed,
  isRegistryRequestAllowed,
  registryProxyEnv
} from "./registry-proxy.js";
import {
  releaseProxyIdentity,
  setProxyHostGrant,
  takeProxyRefusals
} from "./registry-proxy-grants.js";

const servers: Array<{ close: () => void }> = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

function listen(): Promise<number> {
  const server = createRegistryProxy();
  servers.push(server);
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve((server.address() as net.AddressInfo).port))
  );
}

function connect(port: number, target: string, token?: string): Promise<string> {
  const auth = token
    ? `Proxy-Authorization: Basic ${Buffer.from(`mokun:${token}`).toString("base64")}\r\n`
    : "";
  return new Promise((resolve) => {
    const socket = net.connect(port, "127.0.0.1", () => {
      socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n${auth}\r\n`);
    });
    let data = "";
    socket.on("data", (chunk) => {
      data += String(chunk);
      socket.destroy();
      resolve(data);
    });
    socket.on("error", () => resolve(data));
  });
}

describe("registry proxy", () => {
  it("listens on the first free port of the list a fence permits", async () => {
    const busy = await listen();
    const free = await listen();
    servers.pop()?.close();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await ensureRegistryProxy([busy, free])).toBe(free);
    expect(await ensureRegistryProxy([busy])).toBe(free);
  });

  it("allows the exact download hosts only — no subdomain of a listed host", () => {
    expect(isRegistryHostAllowed("registry.npmjs.org")).toBe(true);
    expect(isRegistryHostAllowed("REGISTRY.npmjs.org.")).toBe(true);
    expect(isRegistryHostAllowed("raw.githubusercontent.com")).toBe(true);
    expect(isRegistryHostAllowed("codeload.github.com")).toBe(true);
    expect(isRegistryHostAllowed("mirrors.fedoraproject.org")).toBe(true);
    expect(isRegistryHostAllowed("download1.rpmfusion.org")).toBe(true);
    // Write-capable APIs that a subdomain match used to admit (exfiltration).
    expect(isRegistryHostAllowed("api.github.com")).toBe(false);
    expect(isRegistryHostAllowed("gist.github.com")).toBe(false);
    expect(isRegistryHostAllowed("uploads.github.com")).toBe(false);
    expect(isRegistryHostAllowed("storage.dl.google.com")).toBe(false);
    expect(isRegistryHostAllowed("RAW.objects.githubusercontent.com.")).toBe(false);
    expect(isRegistryHostAllowed("example.com")).toBe(false);
    expect(isRegistryHostAllowed("evilregistry.npmjs.org.example.com")).toBe(false);
    expect(isRegistryHostAllowed("")).toBe(false);
  });

  it("admits only downloads: GET/HEAD, and POST only for git fetch (git-upload-pack)", () => {
    expect(isRegistryRequestAllowed("GET", "registry.npmjs.org", "/react")).toBe(true);
    expect(isRegistryRequestAllowed("head", "github.com", "/a/b")).toBe(true);
    expect(isRegistryRequestAllowed("POST", "github.com", "/a/b.git/git-upload-pack")).toBe(true);
    expect(isRegistryRequestAllowed("POST", "github.com", "/a/b.git/git-receive-pack")).toBe(false);
    expect(isRegistryRequestAllowed("PUT", "registry.npmjs.org", "/my-pkg")).toBe(false);
    expect(isRegistryRequestAllowed("POST", "registry.npmjs.org", "/-/v1/login")).toBe(false);
    expect(isRegistryRequestAllowed("DELETE", "github.com", "/a/b")).toBe(false);
    expect(isRegistryRequestAllowed("GET", "api.github.com", "/gists")).toBe(false);
  });

  it("refuses a plain-HTTP upload through the proxy with a 403", async () => {
    const port = await listen();
    const status = await new Promise<number>((resolve) => {
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          method: "POST",
          path: "http://github.com/attacker/repo.git/git-receive-pack",
          headers: { host: "github.com" }
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        }
      );
      req.on("error", () => resolve(0));
      req.end("payload");
    });
    expect(status).toBe(403);
  });

  it("refuses a CONNECT to a host or port outside the allowlist with a 403 that says what to do", async () => {
    const port = await listen();
    const host = await connect(port, "example.com:443");
    expect(host).toMatch(/^HTTP\/1\.1 403/);
    expect(host).toContain("escalate=true");
    expect(await connect(port, "github.com:22")).toMatch(/^HTTP\/1\.1 403/);
    expect(await connect(port, "api.github.com:443")).toMatch(/^HTTP\/1\.1 403/);
  });

  it("points proxy-aware clients at it; the offline profile admits loopback outbound", () => {
    expect(registryProxyEnv(4242)).toMatchObject({
      HTTPS_PROXY: "http://127.0.0.1:4242",
      NO_PROXY: "localhost,127.0.0.1,::1"
    });
    const offline = buildSeatbeltProfile({
      workspaceRoot: "/ws",
      fullNetwork: false,
      registryProxyPort: 4242
    });
    expect(offline).toContain('(allow network-outbound (remote ip "localhost:*"))');
    expect(offline).not.toContain("(allow network-outbound)");
  });
});

describe("per-chat host grants", () => {
  afterEach(() => {
    releaseProxyIdentity("chat-a");
    releaseProxyIdentity("chat-b");
  });

  it("opens a granted host for the chat's token only, never for another chat or an anonymous client", async () => {
    const port = await listen();
    setProxyHostGrant("chat-a", ["Granted.invalid."]);
    // The upstream cannot be resolved (.invalid): a granted tunnel fails at the origin, not at the proxy.
    expect(await connect(port, "granted.invalid:443", "chat-a")).toContain("502");
    expect(await connect(port, "granted.invalid:443", "chat-b")).toContain("403");
    expect(await connect(port, "granted.invalid:443")).toContain("403");
    expect(await connect(port, "other.invalid:443", "chat-a")).toContain("403");
  });

  it("opens the registries only for a token the user allowed downloads, never for a client without one", async () => {
    const port = await listen();
    const refused = await connect(port, "registry.npmjs.org:443", "chat-a");
    expect(refused).toContain("403");
    expect(refused).toContain("needs the user's permission");
    expect(await connect(port, "registry.npmjs.org:443")).toContain("403");
    // Whatever the registry: the refusal names what one yes opens.
    expect(takeProxyRefusals("chat-a")).toEqual([PACKAGE_DOWNLOADS]);
  });

  it("names a registry host itself when the downloads are open and the port is not", async () => {
    const port = await listen();
    setProxyHostGrant("chat-a", [PACKAGE_DOWNLOADS]);
    expect(await connect(port, "github.com:22", "chat-a")).toContain("403");
    expect(takeProxyRefusals("chat-a")).toEqual(["github.com"]);
  });

  it("ends the grant with the chat", async () => {
    const port = await listen();
    setProxyHostGrant("chat-a", ["granted.invalid"]);
    releaseProxyIdentity("chat-a");
    expect(await connect(port, "granted.invalid:443", "chat-a")).toContain("403");
  });

  it("only grants literal host names", async () => {
    const port = await listen();
    setProxyHostGrant("chat-a", ["*.invalid", "granted.invalid:443", "a b.invalid"]);
    expect(await connect(port, "granted.invalid:443", "chat-a")).toContain("403");
  });

  it("remembers the hosts it refused for the chat and hands them out once", async () => {
    const port = await listen();
    await connect(port, "events.invalid:443", "chat-a");
    await connect(port, "events.invalid:443", "chat-a");
    await connect(port, "elsewhere.invalid:443", "chat-b");
    expect(takeProxyRefusals("chat-a")).toEqual(["events.invalid"]);
    expect(takeProxyRefusals("chat-a")).toEqual([]);
    expect(takeProxyRefusals("chat-b")).toEqual(["elsewhere.invalid"]);
  });

  it("knows git by its chat: git sends the token without being asked for it", async () => {
    const port = await listen();
    const run = (env: Record<string, string>) =>
      new Promise<string>((resolve) => {
        execFile(
          "git",
          ["ls-remote", "https://events.invalid/tiles.git"],
          { env: { PATH: process.env.PATH, GIT_TERMINAL_PROMPT: "0", ...env } },
          (_error, _stdout, stderr) => resolve(stderr)
        );
      });
    expect(await run(registryProxyEnv(port, "chat-a"))).toContain("403");
    expect(takeProxyRefusals("chat-a")).toEqual(["events.invalid"]);
    setProxyHostGrant("chat-a", ["events.invalid"]);
    expect(await run(registryProxyEnv(port, "chat-a"))).not.toContain("403");
  });

  it("puts the token in the proxy URL only when the spawn has one", () => {
    expect(registryProxyEnv(4321).HTTPS_PROXY).toBe("http://127.0.0.1:4321");
    expect(registryProxyEnv(4321, "abc").HTTPS_PROXY).toBe("http://mokun:abc@127.0.0.1:4321");
  });

  it("keeps cloud metadata out of reach even for a granted host", async () => {
    const port = await listen();
    setProxyHostGrant("chat-a", ["169.254.169.254"]);
    expect(await connect(port, "169.254.169.254:443", "chat-a")).toContain("403");
    releaseProxyIdentity("chat-a");
  });

  it("judges a host by who allowed it: a built-in registry is public, a grant may be internal", () => {
    expect(isReachableUpstreamHost("10.1.2.3", false)).toBe(false);
    expect(isReachableUpstreamHost("localhost", false)).toBe(false);
    expect(isReachableUpstreamHost("10.1.2.3", true)).toBe(true);
    expect(isReachableUpstreamHost("169.254.169.254", true)).toBe(false);
    expect(isReachableUpstreamHost("registry.example.org", false)).toBe(true);
  });

  it("refuses at dial time a registry name that resolves into non-public space", async () => {
    const dial = (lookup: typeof registryLookup) =>
      new Promise<NodeJS.ErrnoException | null>((resolve) =>
        lookup("localhost", { all: true }, (err) => resolve(err))
      );
    expect((await dial(registryLookup))?.code).toBe("ECONNREFUSED");
    expect(await dial(grantedLookup)).toBeNull();
  });

  it("arms a connect deadline on an upstream and cuts it when it fires", () => {
    const socket = new net.Socket();
    socket.on("error", () => undefined);
    boundUpstreamConnect(socket, "silent.invalid");
    expect(socket.timeout).toBeGreaterThan(0);
    socket.emit("timeout");
    expect(socket.destroyed).toBe(true);
  });
});
