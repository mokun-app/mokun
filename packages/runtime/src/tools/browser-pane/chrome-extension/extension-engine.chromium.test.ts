/**
 * The browser pane on the user's own Chrome, end to end: Playwright's Chromium
 * with the built Mokun extension loaded stands in for the user's browser, the
 * connect page is opened (and answered) there, and a real `BrowserPaneHost` with
 * the chrome engine drives a local page through the relay. Needs the built
 * extension in `apps/browser-extension/dist` (`npm run build` there).
 */

import { existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import type { BrowserContext, Page } from "playwright";
import { makeTempDir } from "@mokun/core/test-support";

import { loadPlaywrightModule } from "../../browser-verify/playwright.js";
import { runWithObservedToolResults } from "../../../utils/tool-call-context.js";
import { handleBrowserPaneTool } from "../../definitions/handlers/browser-pane-tool-handlers.js";
import { BrowserPaneHost } from "../browser-pane-host.js";
import type { ExtensionPageOpener } from "./extension-connect.js";
import { createMemorySecretStore } from "../../../utils/os-secret-store.js";
import { ChromePairingStore, chromePairingPath } from "./extension-pairing.js";
import { MOKUN_DEV_EXTENSION_ID, type ExtensionProfile } from "./extension-profiles.js";

const DIST = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../../../apps/browser-extension/dist"
);
const BUILT = existsSync(path.join(DIST, "manifest.json"));
const SKIPPED = process.env.MOKUN_SKIP_BROWSER_TESTS === "1";

const PAGE = `<title>Seed packets</title>
<h1>Seed packets</h1>
<input id="q" placeholder="Search packets">
<button id="go" onclick="document.getElementById('out').textContent = 'found ' + document.getElementById('q').value">Go</button>
<p id="out">idle</p>`;

const PROFILE: ExtensionProfile = {
  id: "chromium:Default",
  browser: "chromium",
  browserName: "Chromium",
  profileName: "",
  userDataDir: "/invented/chromium",
  profileDir: "Default",
  extensionId: MOKUN_DEV_EXTENSION_ID,
  executablePath: "/invented/chromium/bin"
};

let browser: BrowserContext | null = null;
let server: Server | null = null;
const hosts: BrowserPaneHost[] = [];

afterEach(async () => {
  for (const host of hosts.splice(0)) await host.dispose();
  await browser?.close();
  browser = null;
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

async function startServer(): Promise<string> {
  server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html" });
    response.end(PAGE);
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function startUserBrowser(): Promise<BrowserContext> {
  const playwright = await loadPlaywrightModule();
  if (!playwright) throw new Error("Playwright is not installed.");
  browser = await playwright.chromium.launchPersistentContext(
    await makeTempDir("mokun-user-chrome-"),
    {
      channel: "chromium",
      headless: true,
      args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`]
    }
  );
  return browser;
}

/** The user's side: the connect page opens in their browser; they press Allow when `allow` says so. */
function userOpener(
  user: BrowserContext,
  answer: { allow: boolean; pair: boolean }
): ExtensionPageOpener {
  return async ({ url }) => {
    const connectPage = await user.newPage();
    await connectPage.goto(url);
    if (!answer.allow) return;
    const asks = connectPage.getByRole("button", { name: "Allow" });
    await asks.waitFor({ timeout: 5_000 });
    if (answer.pair) await connectPage.getByLabel(/connect without asking/i).check();
    await asks.click();
  };
}

function chromeHost(
  user: BrowserContext,
  pairing: ChromePairingStore,
  answer: { allow: boolean; pair: boolean }
) {
  const host = new BrowserPaneHost({
    engine: "chrome",
    chromeEngine: {
      pairing,
      profiles: async () => [PROFILE],
      open: userOpener(user, answer),
      waitMs: { paired: 20_000, asking: 8_000 }
    },
    developerMode: () => true,
    resolveHost: async () => ["93.184.216.34"]
  });
  hosts.push(host);
  return host;
}

type Answer = Record<string, unknown> & {
  tabs?: Array<{ url: string; active: boolean }>;
  connection?: { state: string; browser?: string; note?: string };
};

/** A `browser` call of the conversation after `messages` user messages. */
async function ask(host: BrowserPaneHost, args: Record<string, unknown>, messages = 1) {
  const user = { texts: Array.from({ length: messages }, () => "go on"), nonText: false };
  const raw = await runWithObservedToolResults(
    () => Object.assign([], { user }),
    () => handleBrowserPaneTool("browser", args, host)
  );
  return JSON.parse((raw ?? "null").split("\n")[0] ?? "null") as Answer;
}

/** A page the user has open, with something typed into it. */
async function userPage(user: BrowserContext, url: string): Promise<Page> {
  const page = await user.newPage();
  await page.goto(url);
  await page.locator("#q").fill("half-written order");
  return page;
}

async function pairedStore(): Promise<ChromePairingStore> {
  return new ChromePairingStore(
    chromePairingPath(await makeTempDir("mokun-pairing-")),
    createMemorySecretStore()
  );
}

async function untilTrue(met: () => Promise<boolean> | boolean): Promise<void> {
  for (let tries = 0; tries < 100; tries += 1) {
    if (await met()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("The expected state never came.");
}

// CI builds the extension before the tests, so there a missing build fails instead of skipping.
it.runIf(Boolean(process.env.CI) && !SKIPPED)("has the built extension in CI", () => {
  expect(BUILT, `no manifest.json in ${DIST}`).toBe(true);
});

describe.skipIf(SKIPPED || !BUILT)(
  `BrowserPaneHost on the user's Chrome (needs apps/browser-extension/dist: ${BUILT ? "built" : "NOT built"})`,
  () => {
    it("asks the user once, pairs, drives the page, and leaves the tabs open on close", async () => {
      const base = await startServer();
      const user = await startUserBrowser();
      const pairing = new ChromePairingStore(
        chromePairingPath(await makeTempDir("mokun-pairing-")),
        createMemorySecretStore()
      );

      // First connect: nobody presses Allow yet, so the call says so instead of hanging.
      const waiting = chromeHost(user, pairing, { allow: false, pair: false });
      const refused = await waiting.navigate(`${base}/`, "agent");
      expect(refused.ok).toBe(false);
      expect(refused.error).toMatch(/asking the user to allow/);

      // The user answers on the page that opened; the next call attaches.
      const connectPage = user.pages().find((page) => page.url().includes("connect.html"));
      expect(connectPage).toBeDefined();
      await connectPage!.getByLabel(/connect without asking/i).check();
      await connectPage!.getByRole("button", { name: "Allow" }).click();

      const opened = await waiting.navigate(`${base}/`, "agent");
      expect(opened.ok).toBe(true);
      expect(opened.title).toBe("Seed packets");

      const snapshot = await waiting.agent.snapshot();
      expect(snapshot.snapshot).toContain("Seed packets");
      expect(snapshot.snapshot).toMatch(/button "Go"/);
      expect((await waiting.agent.type({ role: "textbox" }, "tulips")).ok).toBe(true);
      expect((await waiting.agent.click({ role: "button", name: "Go" })).ok).toBe(true);
      expect((await waiting.agent.readText()).text).toContain("found tulips");

      // Second DevTools sessions (evaluate, logs) run as aliases of the tab's session.
      expect(await waiting.agent.evaluate("document.title")).toMatchObject({
        ok: true,
        value: "Seed packets"
      });
      expect((await waiting.agent.consoleLog()).entries).toBeDefined();
      // The page keeps the size of the user's window.
      expect(waiting.state()?.viewport.width).toBeGreaterThan(0);

      const shot = await waiting.agent.screenshot();
      expect(shot.width).toBeGreaterThan(0);
      expect(Buffer.from(shot.base64, "base64").subarray(1, 4).toString()).toBe("PNG");

      const second = await waiting.newTab(`${base}/?two`, "agent");
      expect(second.ok).toBe(true);
      expect(waiting.state()?.tabs.length).toBe(2);
      expect((await waiting.selectTab(waiting.state()!.tabs[0]!.id, "agent")).ok).toBe(true);

      // Closing disconnects only: the user's tabs stay.
      await waiting.close();
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(user.pages().filter((page) => page.url().startsWith(base)).length).toBe(2);

      // Paired: the next connect needs no answer.
      expect(await pairing.get(PROFILE.id)).toBeTruthy();
      const paired = chromeHost(user, pairing, { allow: false, pair: false });
      const again = await paired.navigate(`${base}/?again`, "agent");
      expect(again.ok).toBe(true);
      expect((await paired.agent.readText()).text).toContain("Seed packets");
    }, 120_000);

    it("shows a tab the user picked, and opens other pages beside it", async () => {
      const base = await startServer();
      const user = await startUserBrowser();
      const mine = await userPage(user, `${base}/?mine`);
      const host = chromeHost(user, await pairedStore(), { allow: false, pair: false });

      expect((await ask(host, { action: "tabs" })).connection?.state).toBe("awaiting_user");
      const connectPage = user.pages().find((page) => page.url().includes("connect.html"))!;
      await connectPage.getByText("Seed packets").first().click();
      await connectPage.getByRole("button", { name: "Allow" }).click();

      // The first look connects and names the tab; the second one reads it.
      const first = await ask(host, { action: "snapshot" });
      expect(first.success).toBe(false);
      expect(first.connection).toEqual({ state: "connected", browser: "Chromium" });
      expect(first.tabs).toMatchObject([{ url: `${base}/?mine`, active: true }]);
      const second = await ask(host, { action: "snapshot" });
      expect(String(second.snapshot)).toContain("half-written order");

      const opened = await ask(host, { action: "navigate", url: `${base}/?other` });
      expect(opened).toMatchObject({ success: true, url: `${base}/?other` });
      expect(opened.detail).toMatch(/user's own tab stays/);
      expect(mine.url()).toBe(`${base}/?mine`);
      expect(await mine.locator("#q").inputValue()).toBe("half-written order");
      // Its own tab is navigated in place.
      await ask(host, { action: "navigate", url: `${base}/?third` });
      expect((await ask(host, { action: "tabs" })).tabs).toHaveLength(2);
    }, 120_000);

    it("with a stored pairing: names the group, takes a tab dragged into it, and respects Disconnect", async () => {
      const base = await startServer();
      const user = await startUserBrowser();
      const pairing = await pairedStore();
      const pair = chromeHost(user, pairing, { allow: true, pair: true });
      expect((await ask(pair, { action: "tabs" })).success).toBe(true);
      await ask(pair, { action: "close" });

      const mine = await userPage(user, `${base}/?mine`);
      // Open before the connection: Chrome may put a later tab into Mokun's group.
      const manage = await user.newPage();
      await manage.goto(`chrome-extension://${MOKUN_DEV_EXTENSION_ID}/manage.html`);
      const host = chromeHost(user, pairing, { allow: false, pair: false });
      const alone = await ask(host, { action: "tabs" });
      expect(alone).toMatchObject({ success: true, connection: { state: "connected" } });
      expect(alone.connection?.note).toContain('tab group "Mokun"');

      // The user drags their tab into the group.
      await manage.evaluate(
        `(async () => {
          const [group] = await chrome.tabGroups.query({ title: "Mokun", color: "orange" });
          const [tab] = await chrome.tabs.query({ url: ${JSON.stringify(`${base}/?mine`)} });
          await chrome.tabs.group({ groupId: group.id, tabIds: [tab.id] });
        })()`
      );
      await untilTrue(() => host.holdsBorrowedTab());
      // The tab joins before its address is known.
      let shared = await ask(host, { action: "tabs" });
      await untilTrue(async () => {
        shared = await ask(host, { action: "tabs" });
        return shared.tabs?.some((tab) => tab.url === `${base}/?mine`) === true;
      });
      expect(shared.connection?.note).toBeUndefined();

      await manage.getByRole("button", { name: "Disconnect" }).first().click();
      await untilTrue(() => !host.isOpen());
      const refused = await ask(host, { action: "tabs" });
      expect(refused).toMatchObject({
        success: false,
        connection: { state: "disconnected_by_user" }
      });
      // A later message may ask again: the extension asks the user, pairing or not.
      const later = await ask(host, { action: "tabs" }, 2);
      expect(later.connection?.state).toBe("awaiting_user");
      expect(mine.isClosed()).toBe(false);
    }, 120_000);
  }
);
