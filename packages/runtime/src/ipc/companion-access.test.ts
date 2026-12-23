import { createPrivateKey, X509Certificate } from "node:crypto";
import { existsSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import https from "node:https";
import type { TLSSocket } from "node:tls";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";

import { getCompanionTokenPath } from "@mokun/core";
import { makeTempDirSync } from "@mokun/core/test-support";

import {
  buildPairingLink,
  handlePairRequest,
  sanitizeDeviceName,
  type CompanionAccess
} from "./companion-access.js";
import { IpcAuthThrottle, AUTH_MAX_FAILURES } from "./ipc-auth-throttle.js";
import {
  companionSettingsFile,
  createCompanionAccess,
  followAllowCodeChats,
  PAIRING_TTL_MS,
  RuntimeWakeQueue
} from "./companion-registry.js";
import {
  certificateFingerprint,
  companionStateDir,
  loadOrCreateCompanionTls
} from "./companion-tls.js";
import { IpcServer, type IpcAuditEvent } from "./ipc-server.js";

const servers: IpcServer[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.stop();
});

describe("companion TLS identity", () => {
  it("mints a valid self-signed certificate once and reuses it", () => {
    const dir = makeTempDirSync("mokun-companion-tls-");
    const first = loadOrCreateCompanionTls(dir);
    const cert = new X509Certificate(first.cert);
    expect(cert.verify(cert.publicKey)).toBe(true);
    expect(cert.ca).toBe(false);
    expect(cert.checkPrivateKey(createPrivateKey(first.key))).toBe(true);
    expect(first.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(first.fingerprint).toBe(certificateFingerprint(first.cert));
    expect(loadOrCreateCompanionTls(dir).fingerprint).toBe(first.fingerprint);
    expect(statSync(path.join(companionStateDir(dir), "tls-key.pem")).mode & 0o777).toBe(0o600);
  });

  it("replaces a certificate that is about to expire", () => {
    const dir = makeTempDirSync("mokun-companion-tls-");
    const first = loadOrCreateCompanionTls(dir);
    const tenYearsOn = new Date(Date.now() + 3640 * 86_400_000);
    expect(loadOrCreateCompanionTls(dir, tenYearsOn).fingerprint).not.toBe(first.fingerprint);
  });
});

describe("companion registry", () => {
  function setup() {
    const dir = makeTempDirSync("mokun-companion-reg-");
    let now = 1_000_000;
    const access = createCompanionAccess(dir, () => now);
    return { dir, access, advance: (ms: number) => (now += ms) };
  }

  it("pairs once with a code, stores only a hash, and lists the device", () => {
    const { dir, access } = setup();
    const { code } = access.createPairing();
    const paired = access.redeemPairing(code, "Test iPhone");
    expect(paired).not.toBeNull();
    expect(access.redeemPairing(code, "Second phone")).toBeNull();
    expect(access.authenticate(paired!.token)).toEqual({
      id: paired!.device.id,
      name: "Test iPhone"
    });
    const onDisk = readFileSync(path.join(companionStateDir(dir), "devices.json"), "utf8");
    expect(onDisk).not.toContain(paired!.token);
    expect(access.listDevices().map((d) => d.name)).toEqual(["Test iPhone"]);
  });

  it("keeps the platform a phone names, drops anything else, and leaves old entries valid", () => {
    const { dir, access } = setup();
    const android = access.redeemPairing(access.createPairing().code, "Pixel", "android")!;
    const ios = access.redeemPairing(access.createPairing().code, "Phone", "ios")!;
    const bare = access.redeemPairing(access.createPairing().code, "Old")!;
    expect(access.listDevices().map((d) => d.platform)).toEqual(["android", "ios", undefined]);
    expect(bare.device).not.toHaveProperty("platform");

    const file = path.join(companionStateDir(dir), "devices.json");
    const stored = JSON.parse(readFileSync(file, "utf8")) as { devices: Array<{ id: string }> };
    const edited = stored.devices.map((d) =>
      d.id === ios.device.id ? { ...d, platform: "<script>" } : d
    );
    writeFileSync(file, JSON.stringify({ version: 1, devices: edited }));
    const again = createCompanionAccess(dir);
    expect(again.listDevices().find((d) => d.id === ios.device.id)).not.toHaveProperty("platform");
    expect(again.authenticate(android.token)?.name).toBe("Pixel");
  });

  it("refuses a wrong or expired code and a revoked device", () => {
    const { access, advance } = setup();
    const offer = access.createPairing();
    expect(access.redeemPairing("not-the-code", "Phone")).toBeNull();
    advance(PAIRING_TTL_MS + 1);
    expect(access.redeemPairing(offer.code, "Phone")).toBeNull();

    const fresh = access.createPairing();
    const paired = access.redeemPairing(fresh.code, "Phone")!;
    expect(access.revokeDevice(paired.device.id)).toBe(true);
    expect(access.authenticate(paired.token)).toBeNull();
    expect(access.revokeDevice(paired.device.id)).toBe(false);
  });

  it("keeps devices across restarts and records last seen", () => {
    const { dir, access, advance } = setup();
    const paired = access.redeemPairing(access.createPairing().code, "Phone")!;
    advance(60_000);
    access.authenticate(paired.token);
    const again = createCompanionAccess(dir);
    expect(again.listDevices()[0]?.lastSeenAt).toBe(1_060_000);
    expect(again.authenticate(paired.token)?.name).toBe("Phone");
  });

  it("retires the old shared token file instead of honouring it", () => {
    const dir = makeTempDirSync("mokun-companion-legacy-");
    writeFileSync(getCompanionTokenPath(dir), "shared-token\n");
    createCompanionAccess(dir);
    expect(existsSync(getCompanionTokenPath(dir))).toBe(false);
  });
});

describe("pairing link and device names", () => {
  it("carries address, code, certificate pin and expiry", () => {
    const link = buildPairingLink({
      url: "https://192.168.1.20:8790",
      code: "abc_DEF-123",
      fingerprint: "ab".repeat(32),
      expiresAt: 1_700_000_300_000
    });
    const parsed = new URL(link);
    expect(parsed.protocol).toBe("mokun-companion:");
    expect(parsed.host).toBe("pair");
    expect(parsed.searchParams.get("url")).toBe("https://192.168.1.20:8790");
    expect(parsed.searchParams.get("code")).toBe("abc_DEF-123");
    expect(parsed.searchParams.get("fp")).toBe("ab".repeat(32));
    expect(parsed.searchParams.get("exp")).toBe("1700000300000");
    expect(link).not.toContain("token=");
  });

  it("appends the other origins as repeated alt params, never the primary", () => {
    const link = buildPairingLink({
      url: "https://192.168.1.20:8790",
      code: "c",
      fingerprint: "ab".repeat(32),
      expiresAt: 1,
      alternates: [
        "https://192.168.1.20:8790",
        "https://100.100.1.10:8790",
        "https://10.0.0.5:8790"
      ]
    });
    expect(new URL(link).searchParams.getAll("alt")).toEqual([
      "https://100.100.1.10:8790",
      "https://10.0.0.5:8790"
    ]);
    const bare = buildPairingLink({
      url: "https://192.168.1.20:8790",
      code: "c",
      fingerprint: "f",
      expiresAt: 1,
      alternates: []
    });
    expect(new URL(bare).searchParams.has("alt")).toBe(false);
  });

  it("cleans and caps a device name without splitting an emoji", () => {
    expect(sanitizeDeviceName("  Anna\u0000's iPhone ")).toBe("Anna's iPhone");
    expect(sanitizeDeviceName(42)).toBe("Phone");
    const long = `${"a".repeat(47)}\u{1F600}\u{1F600}`;
    expect(sanitizeDeviceName(long)).toBe("a".repeat(47));
  });
});

describe("pairing rate limit", () => {
  function pairRequest(remote: string, code: string) {
    const req = Readable.from([Buffer.from(JSON.stringify({ code, name: "Phone" }))]) as never as {
      socket: { remoteAddress: string };
    };
    req.socket = { remoteAddress: remote };
    const res = {
      headersSent: false,
      status: 0,
      writeHead(s: number) {
        this.status = s;
      },
      end: vi.fn()
    };
    return { req, res };
  }

  it("locks a remote address out after repeated wrong codes, even for the right one later", async () => {
    const dir = makeTempDirSync("mokun-companion-rate-");
    const access = createCompanionAccess(dir);
    const throttle = new IpcAuthThrottle();
    const offer = access.createPairing();
    for (let i = 0; i < AUTH_MAX_FAILURES; i++) {
      const { req, res } = pairRequest("192.168.1.40", `wrong-${i}`);
      await handlePairRequest(access, throttle, req as never, res as never);
      expect(res.status).toBe(401);
    }
    const blocked = pairRequest("192.168.1.40", "wrong-again");
    await handlePairRequest(access, throttle, blocked.req as never, blocked.res as never);
    expect(blocked.res.status).toBe(429);
    const other = pairRequest("192.168.1.41", offer.code);
    await handlePairRequest(access, throttle, other.req as never, other.res as never);
    expect(other.res.status).toBe(200);
  });
});

describe("pairing body read", () => {
  it("drops a pairing socket that never delivers its body", async () => {
    vi.useFakeTimers();
    try {
      const access = createCompanionAccess(makeTempDirSync("mokun-companion-stall-"));
      const stalled = new Readable({ read() {} }) as never as {
        socket: { remoteAddress: string };
        destroyed: boolean;
      };
      stalled.socket = { remoteAddress: "192.168.1.50" };
      const res = {
        headersSent: false,
        status: 0,
        writeHead(s: number) {
          this.status = s;
        },
        end: vi.fn()
      };
      const pending = handlePairRequest(
        access,
        new IpcAuthThrottle(),
        stalled as never,
        res as never
      );
      await vi.advanceTimersByTimeAsync(10_001);
      await pending;
      expect(res.status).toBe(401);
      expect(stalled.destroyed).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("IpcServer behind the companion door", () => {
  async function boot() {
    const dir = makeTempDirSync("mokun-companion-srv-");
    const access = createCompanionAccess(dir);
    const events: IpcAuditEvent[] = [];
    const server = new IpcServer(
      {
        store: {
          getState: () => ({ activeModel: "m", messages: [], attachments: [], todos: [] }),
          setState: vi.fn(),
          subscribe: () => () => {}
        },
        agentController: { getToolDiagnostics: () => ({}) },
        docsyncController: {},
        selectionStore: {},
        gateway: {},
        workspaceRoot: "/tmp/mokun",
        getAvailableModels: () => [],
        getWorkspaceSummary: () => ""
      } as never,
      0,
      {
        authToken: "mac-app-token",
        companionAccess: access,
        clientAuthTier: "companion",
        onAuditEvent: (event) => events.push(event)
      }
    );
    servers.push(server);
    const port = await server.start();
    return { access, server, port, events };
  }

  /** TLS options that accept this server's own certificate; it names no host to check. */
  const trustOnly = (access: CompanionAccess) => ({
    ca: access.tls.cert,
    checkServerIdentity: () => undefined
  });

  /** What the phone does: trust exactly the pinned certificate, nothing else. */
  function call(
    port: number,
    pin: string,
    method: "GET" | "POST",
    urlPath: string,
    token?: string,
    body?: unknown
  ): Promise<{ status: number; json: Record<string, unknown> }> {
    return new Promise((resolve, reject) => {
      const req = https.request(
        {
          host: "127.0.0.1",
          port,
          path: urlPath,
          method,
          rejectUnauthorized: false,
          agent: false,
          headers: {
            "Content-Type": "application/json",
            ...(token ? { "X-Mokun-Token": token } : {})
          }
        },
        (res) => {
          let text = "";
          res.on("data", (chunk) => (text += chunk));
          res.on("end", () =>
            resolve({ status: res.statusCode ?? 0, json: text ? JSON.parse(text) : {} })
          );
        }
      );
      req.on("error", reject);
      req.on("socket", (socket) => {
        socket.on("secureConnect", () => {
          const seen = (socket as TLSSocket).getPeerCertificate().fingerprint256;
          if (seen.replaceAll(":", "").toLowerCase() !== pin) {
            req.destroy(new Error("certificate does not match the pinned fingerprint"));
          }
        });
      });
      if (body !== undefined) req.write(JSON.stringify(body));
      req.end();
    });
  }

  async function pair(port: number, access: CompanionAccess, name = "Test iPhone") {
    const offer = access.createPairing();
    const reply = await call(port, access.fingerprint, "POST", "/pair", undefined, {
      code: offer.code,
      name
    });
    return reply.json as { deviceId: string; token: string; name: string };
  }

  it("serves TLS with the advertised certificate and refuses a client pinning another one", async () => {
    const { access, port } = await boot();
    const ok = await call(port, access.fingerprint, "POST", "/pair", undefined, { code: "x" });
    expect(ok.status).toBe(401);
    await expect(call(port, "00".repeat(32), "GET", "/health", "anything")).rejects.toThrow(
      /pinned/
    );
    expect((await boot()).access.fingerprint).not.toBe(access.fingerprint);
  });

  it("opens the agent to a paired device and to nobody holding the old shared token", async () => {
    const { access, port } = await boot();
    const device = await pair(port, access);
    expect((await call(port, access.fingerprint, "GET", "/health", device.token)).status).toBe(200);
    const shared = "9f".repeat(32);
    expect((await call(port, access.fingerprint, "GET", "/health", shared)).status).toBe(401);
    expect(
      (await call(port, access.fingerprint, "GET", "/health", device.token)).json
    ).toHaveProperty("endpoints", []);
    expect(
      (await call(port, access.fingerprint, "GET", "/health", "mac-app-token")).json
    ).not.toHaveProperty("endpoints");
    expect((await call(port, access.fingerprint, "GET", "/health")).status).toBe(401);
  });

  it("refuses a revoked device at once, over HTTP and on an open socket", async () => {
    const { access, port, server } = await boot();
    const device = await pair(port, access);
    const closed = new Promise<number>((resolve) => {
      const ws = new WebSocket(`wss://127.0.0.1:${port}/`, {
        ...trustOnly(access),
        headers: { "X-Mokun-Token": device.token }
      });
      ws.on("open", () => {
        void call(
          port,
          access.fingerprint,
          "POST",
          "/api/companion/devices/revoke",
          "mac-app-token",
          {
            id: device.deviceId
          }
        );
      });
      ws.on("close", (code) => resolve(code));
    });
    expect(await closed).toBe(4401);
    expect((await call(port, access.fingerprint, "GET", "/health", device.token)).status).toBe(401);
    server.stop();
  });

  it("lets only the Mac app manage devices", async () => {
    const { access, port } = await boot();
    const device = await pair(port, access);
    const asPhone = await call(
      port,
      access.fingerprint,
      "GET",
      "/api/companion/devices",
      device.token
    );
    expect(asPhone.status).toBe(403);
    const asMac = await call(
      port,
      access.fingerprint,
      "GET",
      "/api/companion/devices",
      "mac-app-token"
    );
    expect((asMac.json.devices as Array<{ name: string }>).map((d) => d.name)).toEqual([
      "Test iPhone"
    ]);
    const offer = await call(
      port,
      access.fingerprint,
      "POST",
      "/api/companion/pairing",
      "mac-app-token",
      {
        url: "https://192.168.1.20:8790"
      }
    );
    const link = new URL(offer.json.link as string);
    expect(link.searchParams.get("fp")).toBe(access.fingerprint);
    expect(
      (
        await call(port, access.fingerprint, "POST", "/api/companion/pairing", "mac-app-token", {
          url: "http://x"
        })
      ).status
    ).toBe(400);
  });

  it("lets the Mac read and set the code-chat switch, on by default and kept across restarts", async () => {
    const { access, port } = await boot();
    const device = await pair(port, access);
    const read = (token: string) =>
      call(port, access.fingerprint, "GET", "/api/companion/settings", token);
    expect((await read("mac-app-token")).json).toEqual({ allowCodeChats: true });
    expect((await read(device.token)).status).toBe(403);
    const set = await call(
      port,
      access.fingerprint,
      "POST",
      "/api/companion/settings",
      "mac-app-token",
      { allowCodeChats: false }
    );
    expect(set.json).toEqual({ allowCodeChats: false });
    expect(access.allowCodeChats()).toBe(false);
    expect(
      (
        await call(port, access.fingerprint, "POST", "/api/companion/settings", "mac-app-token", {
          allowCodeChats: "no"
        })
      ).status
    ).toBe(400);
    expect(
      (
        await call(port, access.fingerprint, "POST", "/api/companion/settings", device.token, {
          allowCodeChats: true
        })
      ).status
    ).toBe(403);
    expect(access.allowCodeChats()).toBe(false);
  });

  it("hands the Mac the queued wake requests, deduped, and only the Mac", async () => {
    const { access, port } = await boot();
    const device = await pair(port, access);
    const poll = (token: string) =>
      call(port, access.fingerprint, "GET", "/api/companion/wake", token);
    access.runtimeWake.enqueue({
      projectId: "0123456789abcdef",
      workspace: "/work/orbit",
      mode: "code"
    });
    access.runtimeWake.enqueue({
      projectId: "0123456789abcdef",
      workspace: "/work/orbit",
      mode: "code"
    });
    access.runtimeWake.enqueue({
      projectId: "fedcba9876543210",
      workspace: "/work/atlas",
      mode: "chat"
    });
    const denied = await poll(device.token);
    expect(denied.status).toBe(403);
    expect(JSON.stringify(denied.json)).not.toContain("/work/");
    expect((await poll("mac-app-token")).json).toEqual({
      requests: [
        { projectId: "0123456789abcdef", workspace: "/work/orbit", mode: "code" },
        { projectId: "fedcba9876543210", workspace: "/work/atlas", mode: "chat" }
      ]
    });
  });

  it("stores the platform the pairing body names and nothing else", async () => {
    const { access, port } = await boot();
    for (const platform of ["android", "windows", 7, undefined]) {
      const offer = access.createPairing();
      const reply = await call(port, access.fingerprint, "POST", "/pair", undefined, {
        code: offer.code,
        name: "Phone",
        platform
      });
      expect(reply.status).toBe(200);
    }
    expect(access.listDevices().map((d) => d.platform)).toEqual([
      "android",
      undefined,
      undefined,
      undefined
    ]);
    const asMac = await call(
      port,
      access.fingerprint,
      "GET",
      "/api/companion/devices",
      "mac-app-token"
    );
    expect((asMac.json.devices as Array<{ platform?: string }>)[0]?.platform).toBe("android");
  });

  it("lets a phone sign out only itself, whatever id its body names", async () => {
    const { access, port } = await boot();
    const mine = await pair(port, access, "Pixel");
    const other = await pair(port, access, "Other");
    const act = (token: string, params?: unknown) =>
      call(port, access.fingerprint, "POST", "/api/action", token, {
        id: "r1",
        method: "revokeOwnDevice",
        params
      });
    expect((await act("mac-app-token")).status).toBe(403);
    expect(access.listDevices()).toHaveLength(2);

    const closed = new Promise<number>((resolve) => {
      const ws = new WebSocket(`wss://127.0.0.1:${port}/`, {
        ...trustOnly(access),
        headers: { "X-Mokun-Token": mine.token }
      });
      ws.on("open", () => void act(mine.token, { id: other.deviceId, deviceId: other.deviceId }));
      ws.on("close", (code) => resolve(code));
    });
    expect(await closed).toBe(4401);
    expect(access.authenticate(mine.token)).toBeNull();
    expect(access.authenticate(other.token)?.name).toBe("Other");
    expect((await call(port, access.fingerprint, "GET", "/health", mine.token)).status).toBe(401);
    expect((await act(mine.token)).status).toBe(401);
  });

  it("logs which phone changed the approval mode", async () => {
    const { access, port, events } = await boot();
    const device = await pair(port, access, "Anna's iPhone");
    const reply = await call(port, access.fingerprint, "POST", "/api/action", device.token, {
      id: "r1",
      method: "setApprovalMode",
      params: { mode: "plan" }
    });
    expect(reply.status).toBe(200);
    const approval = events.find((event) => event.type === "approval");
    expect(approval).toMatchObject({ device: "Anna's iPhone", detail: "setApprovalMode plan" });
  });
});

describe("runtime wake queue", () => {
  const orbit = { projectId: "0123456789abcdef", workspace: "/work/orbit", mode: "code" as const };

  it("answers at once when something waits and drains it", async () => {
    const queue = new RuntimeWakeQueue();
    expect(queue.enqueue(orbit)).toBe(true);
    expect(queue.enqueue(orbit)).toBe(false);
    expect(queue.has(orbit.projectId)).toBe(true);
    expect(await queue.take(60_000)).toEqual([orbit]);
    expect(queue.has(orbit.projectId)).toBe(false);
  });

  it("wakes a waiting poll when a request arrives, and answers empty after the cap", async () => {
    vi.useFakeTimers();
    try {
      const queue = new RuntimeWakeQueue();
      const arrived = queue.take(25_000);
      queue.enqueue(orbit);
      expect(await arrived).toEqual([orbit]);
      const quiet = queue.take(25_000);
      await vi.advanceTimersByTimeAsync(25_000);
      expect(await quiet).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops a poll whose client went away without taking the request", async () => {
    const queue = new RuntimeWakeQueue();
    const gone = new AbortController();
    const poll = queue.take(60_000, gone.signal);
    gone.abort();
    expect(await poll).toEqual([]);
    queue.enqueue(orbit);
    expect(await queue.take(60_000)).toEqual([orbit]);
  });
});

describe("companion settings store", () => {
  it("defaults on and keeps a change across restarts", () => {
    const dir = makeTempDirSync("mokun-companion-settings-");
    const first = createCompanionAccess(dir);
    expect(first.allowCodeChats()).toBe(true);
    first.setAllowCodeChats(false);
    expect(createCompanionAccess(dir).allowCodeChats()).toBe(false);
    first.setAllowCodeChats(true);
    expect(createCompanionAccess(dir).allowCodeChats()).toBe(true);
  });

  it("lets another process follow the code-chat switch", () => {
    const dir = makeTempDirSync("mokun-companion-settings-");
    const follow = followAllowCodeChats(dir);
    expect(follow()).toBe(true);
    const access = createCompanionAccess(dir);
    access.setAllowCodeChats(false);
    expect(follow()).toBe(false);
    access.setAllowCodeChats(true);
    utimesSync(companionSettingsFile(dir), new Date(), new Date(Date.now() + 5_000));
    expect(follow()).toBe(true);
  });
});
