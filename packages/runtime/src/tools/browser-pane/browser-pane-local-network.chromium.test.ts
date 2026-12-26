/**
 * A page the user typed may use its own LAN host fully (fetch and websocket);
 * the same host opened by the agent keeps Chromium's local-network check.
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocketServer } from "ws";

import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { BrowserPaneHost } from "./browser-pane-host.js";

vi.mock("./browser-pane-ad-block.js", () => ({ enableBrowserPaneAdBlock: async () => undefined }));

const hosts: BrowserPaneHost[] = [];
let server: Server | null = null;

afterEach(async () => {
  await Promise.all(hosts.splice(0).map((host) => host.dispose()));
  server?.closeAllConnections();
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

async function startDevice(): Promise<string> {
  server = createServer((req, res) => {
    res.writeHead(200, { "content-type": req.url === "/" ? "text/html" : "text/plain" });
    res.end(req.url === "/" ? "<title>admin</title>ready" : "data");
  });
  const sockets = new WebSocketServer({ server });
  sockets.on("connection", (socket) => socket.on("message", (data) => socket.send(`echo ${data}`)));
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function newHost(): BrowserPaneHost {
  const host = new BrowserPaneHost({ developerMode: () => true });
  hosts.push(host);
  return host;
}

async function reachSelf(host: BrowserPaneHost): Promise<{ fetched: unknown; socket: unknown }> {
  const fetched = await host.agent.evaluate(
    `fetch("/status").then((r) => r.text(), () => "fetch failed")`
  );
  const socket = await host.agent.evaluate(
    `new Promise((resolve) => { const ws = new WebSocket("ws://" + location.host + "/"); ` +
      `ws.onopen = () => ws.send("ping"); ws.onmessage = (event) => resolve(event.data); ` +
      `ws.onerror = () => resolve("websocket failed"); })`
  );
  return { fetched, socket };
}

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")(
  "local network access of a trusted host (Chromium)",
  () => {
    it("opens fetch and websocket for the user's host only, and forgets on close", async () => {
      if (!(await loadPlaywrightModule())) return;
      const base = await startDevice();
      const user = newHost();
      const agent = newHost();

      await user.navigate(`${base}/`, "user");
      const typed = await reachSelf(user);
      expect(JSON.stringify(typed.fetched)).toContain("data");
      expect(JSON.stringify(typed.socket)).toContain("echo ping");

      await agent.navigate(`${base}/`, "agent");
      const opened = await reachSelf(agent);
      expect(JSON.stringify(opened.fetched)).toContain("data");
      expect(JSON.stringify(opened.socket)).toContain("websocket failed");

      await user.close();
      await user.navigate(`${base}/`, "agent");
      expect(JSON.stringify((await reachSelf(user)).socket)).toContain("websocket failed");
    }, 60_000);
  }
);
