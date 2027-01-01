/** Which of a project's own pages a finished run refreshes, against real Chromium. */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocketServer } from "ws";

import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { BrowserPaneHost } from "./browser-pane-host.js";

vi.mock("./browser-pane-ad-block.js", () => ({ enableBrowserPaneAdBlock: async () => undefined }));

const available = Boolean(await loadPlaywrightModule());

describe.runIf(available)("the page after an edit", () => {
  let server: Server;
  let sockets: WebSocketServer;
  let pane: BrowserPaneHost;
  let base = "";
  let served = 0;

  beforeAll(async () => {
    server = createServer((request, response) => {
      if (request.url === "/favicon.ico") return void response.writeHead(404).end();
      served += 1;
      const live =
        request.url === "/live" ? "<script>new WebSocket('ws://'+location.host)</script>" : "";
      const box =
        request.url === "/box" ? "<input type=checkbox id=b><script>b.checked = true</script>" : "";
      response.writeHead(200, { "content-type": "text/html" });
      response.end(`<title>v${served}</title><input id="name" autofocus>${live}${box}`);
    });
    sockets = new WebSocketServer({ server });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    pane = new BrowserPaneHost();
  });
  afterAll(async () => {
    await pane.dispose();
    sockets.close();
    server.close();
  });
  beforeEach(() => void (served = 0));

  const open = async (path: string) => {
    expect((await pane.navigate(`${base}${path}`, "user")).ok).toBe(true);
    expect(served).toBe(1);
  };
  const afterNow = () => Date.now() + 1_000;

  it("is loaded again when it is older than the edit, and not when it is newer", async () => {
    await open("/");
    await pane.refreshAfterEdit(Date.now() - 60_000);
    expect(served).toBe(1);
    await pane.refreshAfterEdit(afterNow());
    expect(served).toBe(2);
  });

  it("keeps what the user typed", async () => {
    await open("/");
    await pane.userInput({ kind: "text", text: "Ada" } as never);
    await pane.refreshAfterEdit(afterNow());
    expect(served).toBe(1);
  });

  it("is loaded again although a box on it is ticked", async () => {
    await open("/box");
    await pane.refreshAfterEdit(afterNow());
    expect(served).toBe(2);
  });

  it("is left to a dev server that holds a socket to it", async () => {
    await open("/live");
    await vi.waitFor(() => expect(sockets.clients.size).toBeGreaterThan(0));
    await pane.refreshAfterEdit(afterNow());
    expect(served).toBe(1);
  });
});
