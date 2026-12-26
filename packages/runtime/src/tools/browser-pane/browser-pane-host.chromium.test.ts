/**
 * The pane host's trust boundary against real Chromium: nothing resolving or
 * redirecting into private space loads, and no token from a sign-in redirect
 * reaches an action result, the pane state or the diagnostics.
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { BrowserPaneHost } from "./browser-pane-host.js";

// The ad blocker downloads its filter lists into the user's config dir.
vi.mock("./browser-pane-ad-block.js", () => ({ enableBrowserPaneAdBlock: async () => undefined }));

let host: BrowserPaneHost | null = null;
let server: Server | null = null;

afterEach(async () => {
  await host?.dispose();
  host = null;
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

async function listen(): Promise<string> {
  server = createServer((req, res) => {
    if (req.url?.startsWith("/app.js")) {
      res.writeHead(200, { "content-type": "text/javascript" });
      res.end("console.log('loaded');");
    } else if (req.url?.startsWith("/to-lan")) {
      res.writeHead(302, { location: "http://10.255.255.1/admin" });
      res.end();
    } else {
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<title>cb</title><p>welcome</p><script src='/app.js?api_key=LIVEKEY'></script>");
    }
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe("BrowserPaneHost admission", () => {
  it("refuses a name that resolves into private space before launching Chromium", async () => {
    host = new BrowserPaneHost({ resolveHost: async () => ["10.0.0.7"] });
    const result = await host.navigate("https://wiki.example.test/", "agent");
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/not allowed/);
    const tab = await host.newTab("https://wiki.example.test/", "agent");
    expect(tab.ok).toBe(false);
    expect(host.isOpen()).toBe(false);
  });
});

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")("BrowserPaneHost (Chromium)", () => {
  it("refuses a redirect into private space and tells the agent why", async () => {
    if (!(await loadPlaywrightModule())) return;
    const base = await listen();
    host = new BrowserPaneHost({ resolveHost: async () => ["93.184.216.34"] });
    const result = await host.navigate(`${base}/to-lan`, "agent");
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/private IP ranges are not allowed/);
  }, 30_000);

  it("keeps OAuth tokens out of every result, state and diagnostic", async () => {
    if (!(await loadPlaywrightModule())) return;
    const base = await listen();
    host = new BrowserPaneHost({ developerMode: () => true });
    const outputs: unknown[] = [];
    outputs.push(
      await host.navigate(`${base}/cb?code=AUTHCODE&state=s1#access_token=FRAGTOKEN`, "agent")
    );
    outputs.push(host.state());
    outputs.push(await host.agent.snapshot());
    outputs.push(await host.agent.readText());
    outputs.push(await host.agent.consoleLog());
    outputs.push(await host.agent.networkLog());
    outputs.push(await host.agent.waitFor({ ms: 10 }));
    const text = JSON.stringify(outputs);
    expect(text).toContain("welcome");
    expect(text).toContain("/cb?code=redacted");
    for (const secret of ["AUTHCODE", "FRAGTOKEN", "LIVEKEY"]) expect(text).not.toContain(secret);
  }, 30_000);
});
