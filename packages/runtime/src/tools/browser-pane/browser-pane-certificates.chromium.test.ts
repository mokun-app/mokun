/**
 * An untrusted certificate against real Chromium and a real TLS server: the
 * navigation stops at a warning only the user can answer, the accepted host
 * (and only it) then loads with its scripts, redirects, cookies and websockets,
 * and closing the browser forgets the exception.
 */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocketServer } from "ws";

import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { BrowserPaneHost } from "./browser-pane-host.js";

vi.mock("./browser-pane-ad-block.js", () => ({ enableBrowserPaneAdBlock: async () => undefined }));

const OPENSSL_CONFIG = `[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = lan-device.invalid
[ext]
subjectAltName = IP:127.0.0.1,DNS:localhost
`;

interface Credentials {
  key: string;
  cert: string;
}

async function selfSignedCredentials(): Promise<Credentials | null> {
  const dir = await makeTempDir("pane-cert-");
  writeFileSync(path.join(dir, "openssl.cnf"), OPENSSL_CONFIG);
  try {
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-days",
        "2",
        "-config",
        "openssl.cnf"
      ].concat(["-keyout", "key.pem", "-out", "cert.pem"]),
      { cwd: dir, stdio: "ignore" }
    );
  } catch {
    return null;
  }
  return {
    key: readFileSync(path.join(dir, "key.pem"), "utf8"),
    cert: readFileSync(path.join(dir, "cert.pem"), "utf8")
  };
}

interface Device {
  base: string;
  requests: string[];
  close(): Promise<void>;
}

async function startDevice(credentials: Credentials): Promise<Device> {
  const requests: string[] = [];
  const server: Server = createServer(credentials, (req, res) => {
    requests.push(req.url ?? "");
    switch (req.url) {
      case "/app.js":
        res.writeHead(200, { "content-type": "text/javascript" });
        res.end("document.title = 'script ran';");
        return;
      case "/login":
        res.writeHead(302, { location: "/", "set-cookie": "session=abc; Path=/" });
        res.end();
        return;
      case "/whoami":
        res.writeHead(200, { "content-type": "text/plain" });
        res.end(req.headers.cookie ?? "no cookie");
        return;
      case "/to-lan":
        res.writeHead(302, { location: "http://10.255.255.1/admin" });
        res.end();
        return;
      default:
        res.writeHead(200, { "content-type": "text/html" });
        res.end("<title>router</title><p>device ready</p><script src='/app.js'></script>");
    }
  });
  const sockets = new WebSocketServer({ server });
  sockets.on("connection", (socket) => socket.on("message", (data) => socket.send(`echo ${data}`)));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    base: `https://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        sockets.close();
        server.closeAllConnections();
        server.close(() => resolve());
      })
  };
}

const hosts: BrowserPaneHost[] = [];
const devices: Device[] = [];

afterEach(async () => {
  await Promise.all(hosts.splice(0).map((host) => host.dispose()));
  await Promise.all(devices.splice(0).map((device) => device.close()));
});

function newHost(): BrowserPaneHost {
  const host = new BrowserPaneHost({ developerMode: () => true });
  hosts.push(host);
  return host;
}

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")(
  "BrowserPaneHost certificate warning (Chromium)",
  () => {
    it("stops at a warning, accepts only on the user's word, and forgets on close", async () => {
      if (!(await loadPlaywrightModule())) return;
      const credentials = await selfSignedCredentials();
      if (!credentials) return;
      const device = await startDevice(credentials);
      devices.push(device);
      const other = await startDevice(credentials);
      devices.push(other);
      const host = newHost();

      const refused = await host.navigate(`${device.base}/`, "user");
      expect(refused.ok).toBe(false);
      expect(refused.error).toMatch(/certificate that is not trusted/);
      expect(host.state()?.certificate).toMatchObject({
        host: new URL(device.base).host,
        kind: "untrusted",
        code: "ERR_CERT_AUTHORITY_INVALID",
        canProceed: true
      });
      expect(device.requests).toEqual([]);

      // The agent gets the same warning and an instruction, never the page.
      const agent = await host.navigate(`${device.base}/`, "agent");
      expect(agent.ok).toBe(false);
      expect(agent.error).toMatch(/Only the user can choose/);
      expect(device.requests).toEqual([]);

      const opened = await host.proceedCertificate();
      expect(opened.ok).toBe(true);
      expect(host.state()?.certificate).toBeUndefined();
      expect((await host.agent.readText()).text).toContain("device ready");
      expect((await host.agent.readText()).title).toBe("script ran");

      // Redirects, cookies and websockets of the accepted host work; others stay refused.
      const login = await host.navigate(`${device.base}/login`, "agent");
      expect(login.ok).toBe(true);
      expect(login.url).toBe(`${device.base}/`);
      await host.navigate(`${device.base}/whoami`, "agent");
      expect((await host.agent.readText()).text).toContain("session=abc");
      const echoed = await host.agent.evaluate(
        `new Promise((resolve) => { const ws = new WebSocket("wss://" + location.host + "/"); ` +
          `ws.onopen = () => ws.send("ping"); ws.onmessage = (event) => resolve(event.data); ` +
          `ws.onerror = () => resolve("websocket failed"); ws.onclose = (e) => resolve("closed " + e.code + " " + e.reason); })`
      );
      expect(JSON.stringify(echoed)).toContain("echo ping");
      const sibling = await host.navigate(`${other.base}/`, "agent");
      expect(sibling.ok).toBe(false);
      expect(other.requests).toEqual([]);

      // A redirect out of the accepted host is still vetted.
      const escape = await host.navigate(`${device.base}/to-lan`, "agent");
      expect(escape.ok).toBe(false);
      expect(escape.error).toMatch(/not allowed/);

      await host.close();
      const forgotten = await host.navigate(`${device.base}/`, "user");
      expect(forgotten.ok).toBe(false);
      expect(host.state()?.certificate).toBeDefined();
    }, 60_000);

    it("keeps exceptions per browser and lets the user dismiss a warning", async () => {
      if (!(await loadPlaywrightModule())) return;
      const credentials = await selfSignedCredentials();
      if (!credentials) return;
      const device = await startDevice(credentials);
      devices.push(device);
      const first = newHost();
      const second = newHost();

      await first.navigate(`${device.base}/`, "user");
      await first.proceedCertificate();
      expect((await first.agent.readText()).text).toContain("device ready");

      const blocked = await second.navigate(`${device.base}/`, "user");
      expect(blocked.ok).toBe(false);
      expect(second.state()?.loading).toBe(false);
      second.dismissCertificate();
      expect(second.state()?.certificate).toBeUndefined();
      expect(second.state()?.loadError).toBeUndefined();
      expect((await second.proceedCertificate()).ok).toBe(false);
    }, 60_000);
  }
);
