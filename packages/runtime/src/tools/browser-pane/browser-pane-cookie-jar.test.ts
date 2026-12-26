import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { createMemorySecretStore } from "../../utils/os-secret-store.js";
import { BrowserPaneCookieJar } from "./browser-pane-cookie-jar.js";
import type { CookieJarContext } from "./browser-pane-cookie-set.js";
import { BrowserCookieImporter } from "./cookie-import/browser-cookie-import.js";
import type { BrowserCookieSource, PaneCookie } from "./cookie-import/browser-cookie-types.js";

function cookie(domain: string, name: string, value = "v"): PaneCookie {
  return {
    name,
    value,
    domain,
    path: "/",
    expires: -1,
    httpOnly: true,
    secure: true,
    sameSite: "Lax"
  };
}

/** A Playwright context stand-in: one cookie per domain/path/name. */
class FakeContext implements CookieJarContext {
  readonly jar = new Map<string, PaneCookie>();
  refuse = new Set<string>();
  private key(c: PaneCookie): string {
    return `${c.domain}|${c.path}|${c.name}`;
  }
  async cookies(): Promise<PaneCookie[]> {
    return [...this.jar.values()];
  }
  async addCookies(cookies: PaneCookie[]): Promise<void> {
    if (cookies.some((c) => this.refuse.has(c.name))) throw new Error("Invalid cookie fields");
    for (const c of cookies) this.jar.set(this.key(c), c);
  }
  async clearCookies(): Promise<void> {
    this.jar.clear();
  }
  set(c: PaneCookie): void {
    this.jar.set(this.key(c), c);
  }
  remove(name: string): void {
    for (const [key, c] of this.jar) if (c.name === name) this.jar.delete(key);
  }
}

const SOURCE: BrowserCookieSource = {
  id: "chrome:Default",
  browser: "chrome",
  browserName: "Google Chrome",
  profileName: "",
  engine: "chromium",
  cookiesPath: "/x",
  lastUsedMs: 1
};

function importer(
  cookies: PaneCookie[],
  sources: BrowserCookieSource[] = [SOURCE]
): BrowserCookieImporter {
  return new BrowserCookieImporter({
    discover: () => sources,
    read: async () => ({ cookies, unreadable: 0 })
  });
}

async function importAll(jar: BrowserPaneCookieJar, sites: string[], persist: boolean) {
  const scan = await jar.importer.scan(SOURCE.id);
  return jar.importCookies(scan.token, sites, persist);
}

describe("BrowserPaneCookieJar", () => {
  it("offers the import once there is a browser, until the user answers", async () => {
    const jar = new BrowserPaneCookieJar({ filePath: null, store: null, importer: importer([]) });
    await jar.whenReady();
    expect(jar.offerPending()).toBe(true);
    await jar.dismissOffer();
    expect(jar.offerPending()).toBe(false);

    const none = new BrowserPaneCookieJar({
      filePath: null,
      store: null,
      importer: importer([], [])
    });
    await none.whenReady();
    expect(none.offerPending()).toBe(false);
  });

  it("puts imported sites into every open pane and every later one; refused cookies are skipped", async () => {
    const jar = new BrowserPaneCookieJar({
      filePath: null,
      store: null,
      importer: importer([
        cookie(".github.com", "gh"),
        cookie(".bank.com", "bank"),
        cookie(".github.com", "bad")
      ])
    });
    const open = new FakeContext();
    open.refuse.add("bad");
    const detach = await jar.attach(open);
    const changes: number[] = [];
    jar.subscribe(() => changes.push(1));

    expect(await importAll(jar, ["github.com"], false)).toEqual({ cookies: 2, sites: 1 });
    expect([...open.jar.values()].map((c) => c.name)).toEqual(["gh"]);
    expect(changes.length).toBe(1);
    expect(jar.offerPending()).toBe(false);

    const later = new FakeContext();
    await jar.attach(later);
    expect([...later.jar.values()].map((c) => c.name).sort()).toEqual(["bad", "gh"]);
    await detach();
  });

  it("writes back each pane's own sign-ins and sign-outs without undoing another pane's", async () => {
    const jar = new BrowserPaneCookieJar({
      filePath: null,
      store: null,
      importer: importer([]),
      captureIntervalMs: 60_000
    });
    const first = new FakeContext();
    const second = new FakeContext();
    const detachFirst = await jar.attach(first);
    const detachSecond = await jar.attach(second);

    first.set(cookie("mail.example.com", "session", "A"));
    second.set(cookie("shop.example.com", "cart", "B"));
    await detachSecond();
    await detachFirst();

    const third = new FakeContext();
    const detachThird = await jar.attach(third);
    expect([...third.jar.values()].map((c) => `${c.name}=${c.value}`).sort()).toEqual([
      "cart=B",
      "session=A"
    ]);

    third.remove("session");
    await detachThird();
    const fourth = new FakeContext();
    await jar.attach(fourth);
    expect([...fourth.jar.values()].map((c) => c.name)).toEqual(["cart"]);
    expect(jar.status()).toMatchObject({ cookies: 1, sites: 1 });
  });

  it("seals the jar on disk with stay-signed-in and restores it after a restart", async () => {
    const dir = await makeTempDir("mokun-cookie-jar-");
    const filePath = path.join(dir, "browser-pane", "cookie-jar.json");
    const store = createMemorySecretStore();
    const jar = new BrowserPaneCookieJar({
      filePath,
      store,
      importer: importer([cookie(".github.com", "user_session", "SECRET-TOKEN")])
    });
    await importAll(jar, ["github.com"], true);
    const onDisk = readFileSync(filePath, "utf8");
    expect(onDisk).not.toContain("SECRET-TOKEN");
    expect(JSON.parse(onDisk)).toMatchObject({ version: 1, offerAnswered: true, persist: true });

    const restarted = new BrowserPaneCookieJar({ filePath, store, importer: importer([]) });
    const pane = new FakeContext();
    await restarted.attach(pane);
    expect([...pane.jar.values()].map((c) => c.value)).toEqual(["SECRET-TOKEN"]);
    expect(restarted.offerPending()).toBe(false);
    expect(restarted.status()).toMatchObject({ persist: true, persistAvailable: true });
  });

  it("keeps sign-ins in memory only without stay-signed-in or without a secure store", async () => {
    const dir = await makeTempDir("mokun-cookie-jar-");
    const filePath = path.join(dir, "cookie-jar.json");
    const jar = new BrowserPaneCookieJar({
      filePath,
      store: null,
      importer: importer([cookie(".github.com", "s", "SECRET-TOKEN")])
    });
    await importAll(jar, ["github.com"], true);
    expect(jar.status()).toMatchObject({ persist: false, persistAvailable: false, cookies: 1 });
    expect(readFileSync(filePath, "utf8")).not.toContain("SECRET-TOKEN");

    const restarted = new BrowserPaneCookieJar({ filePath, store: null, importer: importer([]) });
    await restarted.whenReady();
    expect(restarted.status().cookies).toBe(0);
    expect(restarted.offerPending()).toBe(false);
  });

  it("signs every pane out on clear", async () => {
    const jar = new BrowserPaneCookieJar({
      filePath: null,
      store: null,
      importer: importer([cookie(".github.com", "s")])
    });
    const pane = new FakeContext();
    await jar.attach(pane);
    await importAll(jar, ["github.com"], false);
    expect(pane.jar.size).toBe(1);
    await jar.clear();
    expect(pane.jar.size).toBe(0);
    expect(jar.status().cookies).toBe(0);
  });

  it("keeps a sign-out from being undone by a pane that was open during it", async () => {
    const dir = await makeTempDir("mokun-cookie-jar-");
    const filePath = path.join(dir, "browser-pane", "cookie-jar.json");
    const jar = new BrowserPaneCookieJar({
      filePath,
      store: createMemorySecretStore(),
      importer: importer([cookie(".github.com", "user_session", "SECRET-TOKEN")])
    });
    await importAll(jar, ["github.com"], true);
    const openedBefore = jar.signOutEpoch;
    await jar.saveStorageState(
      { cookies: [], origins: [{ origin: "https://a.test" }] },
      openedBefore
    );
    expect(await jar.loadStorageState()).not.toBeNull();

    await jar.clear();
    // The still-open pane closes after the sign-out and seals its localStorage.
    await jar.saveStorageState(
      { cookies: [], origins: [{ origin: "https://a.test" }] },
      openedBefore
    );
    expect(await jar.loadStorageState()).toBeNull();

    // A pane opened after the sign-out is a fresh session and may seal.
    await jar.saveStorageState({ cookies: [], origins: [] }, jar.signOutEpoch);
    expect(jar.signOutEpoch).toBe(openedBefore + 1);
  });

  it("captureNow flushes an attached pane's pending cookie immediately", async () => {
    const jar = new BrowserPaneCookieJar({ filePath: null, store: null, importer: importer([]) });
    const pane = new FakeContext();
    await jar.attach(pane);
    pane.set(cookie(".example.com", "fresh", "1"));
    await jar.captureNow();
    const later = new FakeContext();
    await jar.attach(later);
    expect([...later.jar.values()].map((c) => c.name)).toContain("fresh");
  });

  it("applies cookies read-only — a foreign context never flows back", async () => {
    const jar = new BrowserPaneCookieJar({
      filePath: null,
      store: null,
      importer: importer([cookie(".github.com", "s", "T")])
    });
    await importAll(jar, ["github.com"], false);
    const foreign = new FakeContext();
    await jar.applyCookiesReadonly(foreign);
    expect(foreign.jar.size).toBe(1);
    foreign.set(cookie(".verify.example", "own", "x"));
    await jar.captureNow();
    expect(jar.status().cookies).toBe(1);
  });

  it("seals the storage snapshot beside the jar and restores it", async () => {
    const dir = await makeTempDir("mokun-cookie-jar-");
    const filePath = path.join(dir, "browser-pane", "cookie-jar.json");
    const store = createMemorySecretStore();
    const jar = new BrowserPaneCookieJar({
      filePath,
      store,
      importer: importer([cookie(".github.com", "s", "T")])
    });
    await importAll(jar, ["github.com"], true);
    await jar.saveStorageState({
      cookies: [],
      origins: [
        {
          origin: "https://app.example.com",
          localStorage: [{ name: "token", value: "SECRET-LS" }]
        }
      ]
    });
    const onDisk = readFileSync(path.join(dir, "browser-pane", "storage-state.json"), "utf8");
    expect(onDisk).not.toContain("SECRET-LS");
    const restored = await jar.loadStorageState();
    expect(restored).toContain("SECRET-LS");
    expect(restored).toContain("https://app.example.com");
  });

  it("drops the sealed storage snapshot on sign out everywhere", async () => {
    const dir = await makeTempDir("mokun-cookie-jar-");
    const filePath = path.join(dir, "browser-pane", "cookie-jar.json");
    const jar = new BrowserPaneCookieJar({
      filePath,
      store: createMemorySecretStore(),
      importer: importer([cookie(".github.com", "s", "T")])
    });
    await importAll(jar, ["github.com"], true);
    await jar.saveStorageState({ cookies: [], origins: [{ origin: "https://a.example" }] });
    const snapshot = path.join(dir, "browser-pane", "storage-state.json");
    expect(existsSync(snapshot)).toBe(true);
    await jar.clear();
    expect(existsSync(snapshot)).toBe(false);
    expect(await jar.loadStorageState()).toBeNull();
  });

  it("keeps the storage snapshot off disk without stay-signed-in or a secure store", async () => {
    const dir = await makeTempDir("mokun-cookie-jar-");
    const filePath = path.join(dir, "browser-pane", "cookie-jar.json");
    const jar = new BrowserPaneCookieJar({
      filePath,
      store: null,
      importer: importer([cookie(".github.com", "s", "T")])
    });
    await importAll(jar, ["github.com"], true);
    await jar.saveStorageState({ cookies: [], origins: [] });
    expect(await jar.loadStorageState()).toBeNull();
  });
});
