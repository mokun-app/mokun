import { chmodSync, copyFileSync, mkdirSync, statSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { makeTempDir } from "@mokun/core/test-support";
import { afterEach, describe, expect, it } from "vitest";

import { BrowserCookieImporter } from "./browser-cookie-import.js";
import { discoverBrowserCookieSources } from "./browser-cookie-sources.js";
import type { BrowserCookieSource } from "./browser-cookie-types.js";
import { parseFirefoxOriginAttributes, readFirefoxCookieStore } from "./firefox-cookie-reader.js";
import { parseFirefoxProfilesIni } from "./firefox-profiles.js";

const NOW_MS = Date.UTC(2026, 9, 8);
const NOW_S = NOW_MS / 1000;
const DAY = 86_400;

const MOZ_COOKIES = `CREATE TABLE moz_cookies (id INTEGER PRIMARY KEY, originAttributes TEXT NOT NULL DEFAULT '',
  name TEXT, value TEXT, host TEXT, path TEXT, expiry INTEGER, lastAccessed INTEGER, creationTime INTEGER,
  isSecure INTEGER, isHttpOnly INTEGER, inBrowserElement INTEGER DEFAULT 0, sameSite INTEGER DEFAULT 0,
  rawSameSite INTEGER DEFAULT 0, schemeMap INTEGER DEFAULT 0, isPartitionedAttributeSet INTEGER DEFAULT 0,
  updateTime INTEGER, CONSTRAINT moz_uniqueid UNIQUE (name, host, path, originAttributes))`;

interface Row {
  name: string;
  host: string;
  value?: string;
  path?: string;
  expiry?: number;
  secure?: boolean;
  httpOnly?: boolean;
  sameSite?: number;
  rawSameSite?: number;
  originAttributes?: string;
}

function insertRows(db: DatabaseSync, rows: Row[]): void {
  const insert = db.prepare(
    `INSERT INTO moz_cookies (originAttributes, name, value, host, path, expiry, isSecure, isHttpOnly, sameSite, rawSameSite)
     VALUES (?,?,?,?,?,?,?,?,?,?)`
  );
  for (const row of rows) {
    insert.run(
      row.originAttributes ?? "",
      row.name,
      row.value ?? "v",
      row.host,
      row.path ?? "/",
      BigInt(row.expiry ?? NOW_S + DAY),
      row.secure === false ? 0 : 1,
      row.httpOnly ? 1 : 0,
      row.sameSite ?? 0,
      row.rawSameSite ?? row.sameSite ?? 0
    );
  }
}

function firefoxSource(cookiesPath: string): BrowserCookieSource {
  return {
    id: "firefox:Profiles/x.default",
    browser: "firefox",
    browserName: "Firefox",
    profileName: "default",
    engine: "firefox",
    cookiesPath,
    lastUsedMs: 0
  };
}

function touch(filePath: string, mtimeSeconds: number, content = ""): void {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, content);
  utimesSync(filePath, mtimeSeconds, mtimeSeconds);
}

const canChmod = process.platform !== "win32" && process.getuid?.() !== 0;
const restore: string[] = [];
afterEach(() => {
  for (const target of restore.splice(0)) chmodSync(target, 0o755);
});
/** Takes away read and search rights; undone after the test so the temp dir can be removed. */
function deny(target: string): void {
  restore.push(target);
  chmodSync(target, 0o000);
}

describe("Firefox originAttributes", () => {
  it("separates containers, isolated and partitioned cookies from the default ones", () => {
    expect(parseFirefoxOriginAttributes("")).toEqual({ usable: true, topLevelSite: null });
    expect(parseFirefoxOriginAttributes("^userContextId=2").usable).toBe(false);
    expect(parseFirefoxOriginAttributes("^firstPartyDomain=example.com").usable).toBe(false);
    expect(parseFirefoxOriginAttributes("^privateBrowsingId=1").usable).toBe(false);
    expect(parseFirefoxOriginAttributes("^partitionKey=%28https%2Cnews.example%29")).toEqual({
      usable: true,
      topLevelSite: "https://news.example"
    });
    expect(parseFirefoxOriginAttributes("^partitionKey=%28https%2Cnews.example%2Cf%29")).toEqual({
      usable: true,
      topLevelSite: "https://news.example"
    });
    expect(
      parseFirefoxOriginAttributes("^userContextId=2&partitionKey=%28https%2Cnews.example%29")
        .usable
    ).toBe(false);
    expect(parseFirefoxOriginAttributes("^partitionKey=garbage").usable).toBe(false);
  });
});

describe("Firefox store", () => {
  it("maps host-only and domain cookies, expiry units, session cookies and SameSite as declared", async () => {
    const dir = await makeTempDir("mokun-firefox-");
    const dbPath = path.join(dir, "cookies.sqlite");
    const db = new DatabaseSync(dbPath);
    db.exec(MOZ_COOKIES);
    insertRows(db, [
      { name: "domain", host: ".mozilla.org", sameSite: 2 },
      { name: "hostonly", host: "www.mozilla.org", expiry: (NOW_S + DAY) * 1000, httpOnly: true },
      { name: "session", host: "app.example.org", expiry: 0 },
      { name: "expired", host: ".old.org", expiry: NOW_S - DAY },
      // Declared nothing (3): a browser default of Lax, not an explicit None.
      { name: "unset", host: ".unset.org", sameSite: 0, rawSameSite: 3 },
      { name: "explicit-none", host: ".none.org", sameSite: 0, rawSameSite: 0 },
      { name: "lax", host: ".lax.org", sameSite: 1 },
      { name: "none-insecure", host: ".plain.org", secure: false, sameSite: 0, rawSameSite: 0 },
      { name: "no-host", host: "" }
    ]);
    db.close();

    const read = readFirefoxCookieStore(firefoxSource(dbPath), NOW_MS);
    expect(
      read.cookies.map((cookie) => [
        cookie.name,
        cookie.domain,
        cookie.expires,
        cookie.httpOnly,
        cookie.sameSite
      ])
    ).toEqual([
      ["domain", ".mozilla.org", NOW_S + DAY, false, "Strict"],
      ["hostonly", "www.mozilla.org", NOW_S + DAY, true, "None"],
      ["session", "app.example.org", -1, false, "None"],
      ["unset", ".unset.org", NOW_S + DAY, false, "Lax"],
      ["explicit-none", ".none.org", NOW_S + DAY, false, "None"],
      ["lax", ".lax.org", NOW_S + DAY, false, "Lax"],
      ["none-insecure", ".plain.org", NOW_S + DAY, false, "Lax"]
    ]);
  });

  it("keeps a site's own partition and the default container, drops containers and embedded partitions", async () => {
    const dir = await makeTempDir("mokun-firefox-");
    const dbPath = path.join(dir, "cookies.sqlite");
    const db = new DatabaseSync(dbPath);
    db.exec(MOZ_COOKIES);
    insertRows(db, [
      { name: "signin", host: ".shop.example" },
      {
        name: "own-chips",
        host: ".shop.example",
        originAttributes: "^partitionKey=%28https%2Cshop.example%29"
      },
      {
        name: "embedded",
        host: ".ads.example",
        originAttributes: "^partitionKey=%28https%2Cshop.example%29"
      },
      { name: "work", host: ".shop.example", originAttributes: "^userContextId=3" },
      {
        name: "work-chips",
        host: ".shop.example",
        originAttributes: "^userContextId=3&partitionKey=%28https%2Cshop.example%29"
      }
    ]);
    db.close();

    const read = readFirefoxCookieStore(firefoxSource(dbPath), NOW_MS);
    expect(read.cookies.map((cookie) => [cookie.name, cookie.partitionKey])).toEqual([
      ["signin", undefined],
      ["own-chips", "https://shop.example"]
    ]);
  });

  it("reads cookies that only the write-ahead log of a running Firefox holds", async () => {
    const dir = await makeTempDir("mokun-firefox-");
    const dbPath = path.join(dir, "cookies.sqlite");
    const live = new DatabaseSync(dbPath);
    live.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;");
    live.exec(MOZ_COOKIES);
    insertRows(live, [{ name: "old", host: ".site.example" }]);
    live.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    insertRows(live, [{ name: "fresh", host: ".site.example" }]);
    try {
      expect(statSync(`${dbPath}-wal`).size).toBeGreaterThan(0);
      // The main file alone does not have it.
      const alone = path.join(dir, "alone.sqlite");
      copyFileSync(dbPath, alone);
      const check = new DatabaseSync(alone);
      expect(check.prepare("SELECT count(*) AS n FROM moz_cookies").get()).toMatchObject({ n: 1 });
      check.close();

      const read = readFirefoxCookieStore(firefoxSource(dbPath), NOW_MS);
      expect(read.cookies.map((cookie) => cookie.name).sort()).toEqual(["fresh", "old"]);
    } finally {
      live.close();
    }
  });

  it.skipIf(!canChmod)("says what to grant when the OS refuses the cookie file", async () => {
    const dir = await makeTempDir("mokun-firefox-");
    const dbPath = path.join(dir, "cookies.sqlite");
    writeFileSync(dbPath, "");
    deny(dbPath);
    expect(() => readFirefoxCookieStore(firefoxSource(dbPath), NOW_MS)).toThrowError(
      expect.objectContaining({
        code: "access_denied",
        message: expect.stringContaining("Firefox")
      })
    );
  });
});

describe("Firefox profiles.ini", () => {
  it("reads profiles, installation defaults and the legacy default flag (BOM, CRLF)", () => {
    const parsed = parseFirefoxProfilesIni(
      "﻿[Install4F96D1932A9F858E]\r\nDefault=Profiles/a1.default-release\r\nLocked=1\r\n\r\n" +
        "[Profile1]\r\nName=dev\r\nIsRelative=0\r\nPath=/abs/dev\r\nDefault=1\r\n\r\n" +
        "[Profile0]\r\nName=default-release\r\nIsRelative=1\r\nPath=Profiles/a1.default-release\r\n\r\n" +
        "[General]\r\nStartWithLastProfile=1\r\nVersion=2\r\n"
    );
    expect(parsed.installDefaults).toEqual(["Profiles/a1.default-release"]);
    expect(parsed.profiles).toEqual([
      { name: "dev", path: "/abs/dev", relative: false, isDefault: true },
      {
        name: "default-release",
        path: "Profiles/a1.default-release",
        relative: true,
        isDefault: false
      }
    ]);
  });
});

describe("Firefox discovery", () => {
  it("lists the installation's default profile before a more recently used one", async () => {
    const home = await makeTempDir("mokun-ff-home-");
    const root = path.join(home, "Library", "Application Support", "Firefox");
    mkdirSync(root, { recursive: true });
    writeFileSync(
      path.join(root, "profiles.ini"),
      "[Profile1]\nName=dev\nIsRelative=1\nPath=Profiles/b2.dev\n\n[Profile0]\nName=default-release\nIsRelative=1\nPath=Profiles/a1.default-release\n\n[Install4F96D1932A9F858E]\nDefault=Profiles/a1.default-release\n"
    );
    touch(path.join(root, "Profiles", "a1.default-release", "cookies.sqlite"), 1_000);
    touch(path.join(root, "Profiles", "b2.dev", "cookies.sqlite"), 5_000);
    // A profile that never held cookies is not a source.
    mkdirSync(path.join(root, "Profiles", "c3.empty"), { recursive: true });

    const sources = discoverBrowserCookieSources({
      platform: "darwin",
      homeDir: home,
      env: {},
      applicationDirs: []
    });
    expect(sources.map((source) => [source.id, source.profileName, source.isDefault])).toEqual([
      ["firefox:Profiles/a1.default-release", "default-release", true],
      ["firefox:Profiles/b2.dev", "dev", false]
    ]);
    expect(sources[0]?.bundleId).toBe("org.mozilla.firefox");
  });

  it("finds Profile Groups profiles and unlisted profile folders, named from the store or the folder", async () => {
    const home = await makeTempDir("mokun-ff-home-");
    const root = path.join(home, "Library", "Application Support", "Firefox");
    mkdirSync(path.join(root, "Profile Groups"), { recursive: true });
    const store = new DatabaseSync(path.join(root, "Profile Groups", "ABCD1234.sqlite"));
    store.exec(
      "CREATE TABLE Profiles (id INTEGER PRIMARY KEY, path TEXT NOT NULL, name TEXT NOT NULL, avatar TEXT NOT NULL, themeId TEXT NOT NULL, themeFg TEXT NOT NULL, themeBg TEXT NOT NULL)"
    );
    store
      .prepare(
        "INSERT INTO Profiles (path, name, avatar, themeId, themeFg, themeBg) VALUES (?,?,?,?,?,?)"
      )
      .run("Profiles/zz1.Work-profile", "Arbeit", "book", "default", "#000", "#fff");
    store.close();
    touch(path.join(root, "Profiles", "zz1.Work-profile", "cookies.sqlite"), 3_000);
    touch(path.join(root, "Profiles", "qq2.Privat", "cookies.sqlite"), 2_000);

    const sources = discoverBrowserCookieSources({
      platform: "darwin",
      homeDir: home,
      env: {},
      applicationDirs: []
    });
    expect(sources.map((source) => [source.id, source.profileName])).toEqual([
      ["firefox:Profiles/zz1.Work-profile", "Arbeit"],
      ["firefox:Profiles/qq2.Privat", "Privat"]
    ]);
  });

  it("reads the Linux Snap and Flatpak roots and counts the log's write time as use", async () => {
    const home = await makeTempDir("mokun-ff-home-");
    const flatpak = path.join(home, ".var", "app", "org.mozilla.firefox", ".mozilla", "firefox");
    mkdirSync(flatpak, { recursive: true });
    writeFileSync(
      path.join(flatpak, "profiles.ini"),
      "[Profile0]\nName=default\nIsRelative=1\nPath=k9.default\n"
    );
    touch(path.join(flatpak, "k9.default", "cookies.sqlite"), 1_000);
    touch(path.join(flatpak, "k9.default", "cookies.sqlite-wal"), 9_000);
    const snap = path.join(home, "snap", "firefox", "common", ".mozilla", "firefox");
    mkdirSync(snap, { recursive: true });
    writeFileSync(
      path.join(snap, "profiles.ini"),
      "[Profile0]\nName=snap\nIsRelative=1\nPath=s1.default\n"
    );
    touch(path.join(snap, "s1.default", "cookies.sqlite"), 2_000);

    const sources = discoverBrowserCookieSources({ platform: "linux", homeDir: home, env: {} });
    expect(sources.map((source) => [source.id, source.lastUsedMs])).toEqual([
      ["firefox:k9.default", 9_000_000],
      ["firefox:s1.default", 2_000_000]
    ]);
  });
});

describe.skipIf(!canChmod)("a browser whose data the OS withholds", () => {
  async function setup(): Promise<{ home: string; support: string; firefox: string }> {
    const home = await makeTempDir("mokun-ff-home-");
    const support = path.join(home, "Library", "Application Support");
    const firefox = path.join(support, "Firefox");
    mkdirSync(path.join(firefox, "Profiles", "a1.default-release"), { recursive: true });
    writeFileSync(
      path.join(firefox, "profiles.ini"),
      "[Profile0]\nName=default-release\nIsRelative=1\nPath=Profiles/a1.default-release\n"
    );
    touch(path.join(firefox, "Profiles", "a1.default-release", "cookies.sqlite"), 1_000);
    return { home, support, firefox };
  }

  it("still offers Firefox, and a scan says what to grant", async () => {
    const { home, firefox } = await setup();
    deny(firefox);
    const options = { platform: "darwin" as const, homeDir: home, env: {}, applicationDirs: [] };
    const sources = discoverBrowserCookieSources(options);
    expect(sources).toHaveLength(1);
    expect(sources[0]).toMatchObject({
      id: "firefox:protected",
      browserName: "Firefox",
      bundleId: "org.mozilla.firefox",
      protected: true
    });

    const importer = new BrowserCookieImporter({
      discover: () => discoverBrowserCookieSources(options),
      read: async () => ({ cookies: [], unreadable: 0 })
    });
    await expect(importer.scan("firefox:protected")).rejects.toMatchObject({
      code: "access_denied",
      message: expect.stringContaining(
        process.platform === "darwin" ? "Full Disk Access" : "permission denied"
      )
    });
  });

  it("scans the profile once access is granted, without listing the sources again", async () => {
    const { home, firefox } = await setup();
    deny(firefox);
    const options = { platform: "darwin" as const, homeDir: home, env: {}, applicationDirs: [] };
    const scanned: string[] = [];
    const importer = new BrowserCookieImporter({
      discover: () => discoverBrowserCookieSources(options),
      read: async (source) => {
        scanned.push(source.id);
        return { cookies: [], unreadable: 0 };
      }
    });
    expect(importer.sources().map((source) => source.id)).toEqual(["firefox:protected"]);
    chmodSync(firefox, 0o755);
    const scan = await importer.scan("firefox:protected");
    expect(scanned).toEqual(["firefox:Profiles/a1.default-release"]);
    expect(scan.source.profileName).toBe("default-release");
  });

  it("offers an installed browser the OS will not even confirm, never an absent one", async () => {
    const { home, support } = await setup();
    const applications = path.join(home, "Applications");
    mkdirSync(path.join(applications, "Firefox.app"), { recursive: true });
    deny(support);
    const options = { platform: "darwin" as const, homeDir: home, env: {} };
    expect(
      discoverBrowserCookieSources({ ...options, applicationDirs: [applications] }).map(
        (source) => source.id
      )
    ).toEqual(["firefox:protected"]);
    expect(discoverBrowserCookieSources({ ...options, applicationDirs: [] })).toEqual([]);
  });

  it("holds for Chromium browsers too", async () => {
    const home = await makeTempDir("mokun-ff-home-");
    const chrome = path.join(home, "Library", "Application Support", "Google", "Chrome");
    touch(path.join(chrome, "Default", "Cookies"), 1_000);
    writeFileSync(path.join(chrome, "Local State"), "{}");
    deny(chrome);
    const sources = discoverBrowserCookieSources({
      platform: "darwin",
      homeDir: home,
      env: {},
      applicationDirs: []
    });
    expect(sources.map((source) => [source.id, source.protected, source.engine])).toEqual([
      ["chrome:protected", true, "chromium"]
    ]);
  });
});
