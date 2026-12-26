/**
 * What the agent's page actions do on a single-page app against real Chromium:
 * refs and scoped snapshots, content that renders after the navigation, text
 * waits and text targets inside table cells and frames, and the reason a click
 * fails. The pages are invented; the server answers the data request late the
 * way a real backend does.
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { BrowserPaneHost } from "./browser-pane-host.js";

vi.mock("./browser-pane-ad-block.js", () => ({ enableBrowserPaneAdBlock: async () => undefined }));

const APP_PAGE = `<title>Gateway</title>
<nav><a href="#fw">Firewall</a><a href="#cl">Clients</a><input placeholder="Search clients"></nav>
<div style="display:none">Firewall (collapsed copy)</div>
<main id="root">Loading</main>
<div id="overlay" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,.2)"></div>
<script>
document.addEventListener("click", (event) => {
  const el = event.target;
  if (el.getAttribute("role") === "option") el.setAttribute("aria-selected", "true");
  if (el.id === "cols") document.getElementById("overlay").style.display = "block";
});
fetch("/data").then((r) => r.json()).then((rows) => {
  const cells = rows.map((ip) => "<tr><td>" + ip + "</td><td><button>Edit</button></td></tr>").join("");
  document.getElementById("root").innerHTML =
    "<h1><span style='display:contents'>Policy Table</span></h1>" +
    "<button id='cols'>Customize Columns</button>" +
    "<table>" + cells + "</table>" +
    "<div role='listbox' aria-label='Pages'><div role='option' tabindex='0'>Page 1</div>" +
    "<div role='option' tabindex='0'>Page 2</div></div>" +
    "<iframe src='/frame'></iframe>";
});
</script>`;

const FRAME_PAGE = `<table><tr><td>192.168.7.7</td><td><button onclick="document.title='frame-clicked'">Reboot</button></td></tr></table>`;

let host: BrowserPaneHost | null = null;
let server: Server | null = null;

afterEach(async () => {
  await host?.dispose();
  host = null;
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

async function openApp(): Promise<string> {
  server = createServer((req, res) => {
    if (req.url === "/data") {
      setTimeout(() => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(["103.146.110.246", "10.20.30.40"]));
      }, 700);
      return;
    }
    res.writeHead(200, { "content-type": "text/html" });
    res.end(req.url === "/frame" ? FRAME_PAGE : APP_PAGE);
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  host = new BrowserPaneHost({ resolveHost: async () => ["93.184.216.34"] });
  const opened = await host.navigate(`${base}/`, "agent");
  expect(opened.ok).toBe(true);
  return base;
}

function refOf(snapshot: string, line: RegExp): string {
  const found = snapshot.split("\n").find((entry) => line.test(entry));
  const ref = found ? /\[ref=(\w+)\]/.exec(found)?.[1] : undefined;
  if (!ref) throw new Error(`no ref for ${line} in:\n${snapshot}`);
  return ref;
}

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")(
  "agent page actions (Chromium)",
  () => {
    it("settles a navigation on the content the page fetches", async () => {
      if (!(await loadPlaywrightModule())) return;
      await openApp();
      const read = await host!.agent.readText();
      expect(read.text).toContain("Policy Table");
      expect(read.text).toContain("103.146.110.246");
    }, 30_000);

    it("scopes a snapshot to a region and clicks the ref it gave", async () => {
      if (!(await loadPlaywrightModule())) return;
      await openApp();
      const scoped = await host!.agent.snapshot({ target: { selector: "[role=listbox]" } });
      expect(scoped.snapshot).toContain("listbox");
      expect(scoped.snapshot).toContain('option "Page 2"');
      expect(scoped.snapshot).not.toContain("Firewall");
      const ref = refOf(scoped.snapshot, /option "Page 2"/);

      const clicked = await host!.agent.click({ ref });
      expect(clicked.ok).toBe(true);
      expect(clicked.detail).toContain("target selected=true");
      const again = await host!.agent.snapshot({ target: { ref } });
      expect(again.snapshot).toContain("[selected]");
    }, 30_000);

    it("says a stale ref is gone and a missing scope is missing", async () => {
      if (!(await loadPlaywrightModule())) return;
      await openApp();
      await host!.agent.snapshot();
      const stale = await host!.agent.click({ ref: "e9999" });
      expect(stale.ok).toBe(false);
      expect(stale.error).toMatch(/Ref e9999 is not on the page.*snapshot again/i);
      await expect(host!.agent.snapshot({ target: { selector: "#nothing-here" } })).rejects.toThrow(
        /No element matches/
      );
    }, 30_000);

    it("waits for text a wrapper without a box shows, and finds cell text in a table and a frame", async () => {
      if (!(await loadPlaywrightModule())) return;
      await openApp();
      const waited = await host!.agent.waitFor({ text: "policy table", ms: 3_000 });
      expect(waited.ok).toBe(true);

      const cell = await host!.agent.click({ text: "103.146.110.246" });
      expect(cell.ok).toBe(true);

      const inFrame = await host!.agent.waitFor({ text: "192.168.7.7", ms: 3_000 });
      expect(inFrame.ok).toBe(true);
      const reboot = await host!.agent.click({ role: "button", name: "Reboot" });
      expect(reboot.ok).toBe(true);
      expect(reboot.title).toBe("Gateway");
    }, 30_000);

    it("tells what covers a target that cannot be clicked", async () => {
      if (!(await loadPlaywrightModule())) return;
      await openApp();
      expect((await host!.agent.click({ role: "button", name: "Customize Columns" })).ok).toBe(
        true
      );
      const blocked = await host!.agent.click({ role: "button", name: "Edit", nth: 0 });
      expect(blocked.ok).toBe(false);
      expect(blocked.error).toMatch(/Click failed: .*Why: .*overlay.*intercepts pointer events/s);
    }, 30_000);

    it("types into a field found by its placeholder and answers with the focused field", async () => {
      if (!(await loadPlaywrightModule())) return;
      await openApp();
      const typed = await host!.agent.type({ text: "Search clients" }, "alpha", {});
      expect(typed.ok).toBe(true);
      expect(typed.detail).toContain("matched by placeholder");
      expect(typed.detail).toContain("focus textbox “Search clients” value=“alpha”");
    }, 30_000);
  }
);
