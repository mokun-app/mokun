/**
 * `find` against real Chromium on an invented shop page: matches in several
 * languages, refs the click accepts, matches inside a frame, role and selector
 * narrowing, the attribute lookup, truncation, and refs of the last snapshot
 * that a find leaves valid.
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { BrowserPaneHost } from "./browser-pane-host.js";

vi.mock("./browser-pane-ad-block.js", () => ({ enableBrowserPaneAdBlock: async () => undefined }));

const ITEMS = Array.from(
  { length: 15 },
  (_, at) => `<button class="item">Artikel ${at + 1}</button>`
).join("");

const SHOP_PAGE = `<title>Laden</title>
<nav><a href="#hilfe">Hilfe</a><a href="#kasse">Zur Kasse</a></nav>
<button onclick="document.title='hinzugefuegt'">カートに追加</button>
<label for="fn">Prénom complet</label><input id="fn">
<input placeholder="Suche nach Produkten">
<button title="Schließen" onclick="document.title='geschlossen'">×</button>
<div id="box"><button>Weiter</button><p>Willkommen im Laden</p></div>
<div style="display:none"><button>Kasse (versteckt)</button></div>
${ITEMS}
<iframe src="/frame"></iframe>`;

const FRAME_PAGE = `<button onclick="parent.document.title='im-rahmen'">Rahmen öffnen</button>`;

let host: BrowserPaneHost | null = null;
let server: Server | null = null;

afterEach(async () => {
  await host?.dispose();
  host = null;
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

async function openShop(): Promise<void> {
  server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(req.url === "/frame" ? FRAME_PAGE : SHOP_PAGE);
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  host = new BrowserPaneHost({ resolveHost: async () => ["93.184.216.34"] });
  expect((await host.navigate(`${base}/`, "agent")).ok).toBe(true);
}

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")("find (Chromium)", () => {
  it("returns refs that click accepts, in any language", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openShop();
    const japanese = await host!.interactions.find({ target: { text: "カート" } });
    expect(japanese.matches).toHaveLength(1);
    expect(japanese.matches[0]).toMatchObject({ role: "button", name: "カートに追加" });
    const clicked = await host!.agent.click({ ref: japanese.matches[0]!.ref });
    expect(clicked.ok).toBe(true);
    expect(clicked.title).toBe("hinzugefuegt");

    const french = await host!.interactions.find({ target: { text: "prenom" } });
    expect(french.matches[0]).toMatchObject({ role: "textbox", name: "Prénom complet" });
    const german = await host!.interactions.find({ target: { text: "kasse" } });
    expect(german.matches.map((match) => match.name)).toEqual(["Zur Kasse"]);
  }, 30_000);

  it("finds inside a frame and by placeholder", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openShop();
    const inFrame = await host!.interactions.find({ target: { text: "rahmen" } });
    expect(inFrame.matches).toHaveLength(1);
    expect(inFrame.matches[0]!.ref).toMatch(/^f\d+e\d+$/);
    expect((await host!.agent.click({ ref: inFrame.matches[0]!.ref })).ok).toBe(true);
    expect((await host!.state())?.title).toBe("im-rahmen");

    const field = await host!.interactions.find({ target: { text: "Suche nach" } });
    expect(field.matches[0]).toMatchObject({ role: "textbox", name: "Suche nach Produkten" });
  }, 30_000);

  it("finds an element by a title its name does not carry", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openShop();
    const exact = await host!.interactions.find({ target: { text: "Schließen" } });
    expect(exact.matches).toHaveLength(1);
    expect(exact.matches[0]).toMatchObject({ role: "button", name: "×" });
    expect((await host!.agent.click({ ref: exact.matches[0]!.ref })).title).toBe("geschlossen");
  }, 30_000);

  it("narrows by role and by selector, and lists what a selector matches", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openShop();
    const links = await host!.interactions.find({ target: { role: "link" } });
    expect(links.matches.map((match) => match.name)).toEqual(["Hilfe", "Zur Kasse"]);
    const hidden = await host!.interactions.find({ target: { text: "versteckt" } });
    expect(hidden.matches).toHaveLength(0);

    const inBox = await host!.interactions.find({ target: { selector: "#box", role: "button" } });
    expect(inBox.matches.map((match) => match.name)).toEqual(["Weiter"]);
    const roots = await host!.interactions.find({ target: { selector: "#box" } });
    expect(roots.matches).toHaveLength(1);
    expect(roots.matches[0]!.role).toBe("generic");
    await expect(host!.interactions.find({ target: { selector: "div[" } })).rejects.toThrow(
      /Invalid selector/
    );
  }, 30_000);

  it("limits the list and says it was cut", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openShop();
    const some = await host!.interactions.find({ target: { text: "Artikel" }, limit: 5 });
    expect(some.matches).toHaveLength(5);
    expect(some.truncated).toBe(true);
    const all = await host!.interactions.find({ target: { text: "Artikel" }, limit: 40 });
    expect(all.matches).toHaveLength(15);
    expect(all.truncated).toBe(false);
    await expect(host!.interactions.find({ target: {} })).rejects.toThrow(/find needs/);
  }, 30_000);

  it("keeps the refs of the last snapshot valid", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openShop();
    const snapshot = (await host!.agent.snapshot()).snapshot;
    const ref = /button "Weiter" \[ref=(\w+)\]/.exec(snapshot)?.[1];
    expect(ref).toBeTruthy();
    await host!.interactions.find({ target: { selector: "#box", text: "Willkommen" } });
    await host!.interactions.find({ target: { text: "Schließen" } });
    expect((await host!.agent.click({ ref: ref! })).ok).toBe(true);
  }, 30_000);
});
