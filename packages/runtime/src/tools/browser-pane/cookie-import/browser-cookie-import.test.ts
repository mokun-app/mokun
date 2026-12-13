import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { BrowserCookieImporter, groupCookiesBySite } from "./browser-cookie-import.js";
import {
  discoverBrowserCookieSources,
  summarizeBrowserCookieSource
} from "./browser-cookie-sources.js";
import { cookieSiteOf } from "./browser-cookie-store-file.js";
import type { BrowserCookieSource, PaneCookie } from "./browser-cookie-types.js";

function cookie(domain: string, name = "c"): PaneCookie {
  return {
    name,
    value: "v",
    domain,
    path: "/",
    expires: -1,
    httpOnly: false,
    secure: true,
    sameSite: "Lax"
  };
}

function touch(filePath: string, mtimeSeconds: number): void {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, "");
  utimesSync(filePath, mtimeSeconds, mtimeSeconds);
}

describe("cookie sites", () => {
  it("groups subdomains and host-only cookies into one registrable site", () => {
    expect(cookieSiteOf(".mail.google.com")).toBe("google.com");
    expect(cookieSiteOf("www.bbc.co.uk")).toBe("bbc.co.uk");
    expect(
      groupCookiesBySite([
        cookie(".github.com", "a"),
        cookie("github.com", "b"),
        cookie("gist.github.com", "c"),
        cookie(".example.org")
      ])
    ).toEqual([
      { site: "github.com", cookies: 3 },
      { site: "example.org", cookies: 1 }
    ]);
  });
});

describe("browser cookie sources", () => {
  it("lists Chromium profiles by their own names and Firefox profiles, most recent first", async () => {
    const home = await makeTempDir("mokun-cookie-home-");
    const support = path.join(home, "Library", "Application Support");
    const chrome = path.join(support, "Google", "Chrome");
    mkdirSync(chrome, { recursive: true });
    writeFileSync(
      path.join(chrome, "Local State"),
      JSON.stringify({
        profile: {
          info_cache: { Default: { name: "Mein Chrome" }, "Profile 2": { name: "Work" }, Ghost: {} }
        }
      })
    );
    touch(path.join(chrome, "Default", "Cookies"), 1_000);
    touch(path.join(chrome, "Profile 2", "Network", "Cookies"), 3_000);
    const firefox = path.join(support, "Firefox");
    mkdirSync(firefox, { recursive: true });
    writeFileSync(
      path.join(firefox, "profiles.ini"),
      "[General]\nStartWithLastProfile=1\n\n[Profile0]\nName=default-release\nIsRelative=1\nPath=Profiles/abc.default-release\n"
    );
    touch(path.join(firefox, "Profiles", "abc.default-release", "cookies.sqlite"), 2_000);

    const sources = discoverBrowserCookieSources({ platform: "darwin", homeDir: home, env: {} });
    const withoutSafari = sources.filter((source) => source.browser !== "safari");
    expect(withoutSafari.map((source) => [source.id, source.profileName])).toEqual([
      ["chrome:Profile 2", "Work"],
      ["firefox:Profiles/abc.default-release", "default-release"],
      ["chrome:Default", "Mein Chrome"]
    ]);
    expect(withoutSafari[0]?.safeStorage?.keychainService).toBe("Chrome Safe Storage");
    expect(summarizeBrowserCookieSource(withoutSafari[0]!)).toEqual({
      id: "chrome:Profile 2",
      browser: "chrome",
      browserName: "Google Chrome",
      profileName: "Work",
      bundleId: "com.google.Chrome"
    });
  });

  it("reads Linux and Windows layouts", async () => {
    const home = await makeTempDir("mokun-cookie-home-");
    touch(
      path.join(home, ".config", "BraveSoftware", "Brave-Browser", "Default", "Cookies"),
      1_000
    );
    expect(
      discoverBrowserCookieSources({ platform: "linux", homeDir: home, env: {} }).map((s) => s.id)
    ).toEqual(["brave:Default"]);

    const local = path.join(home, "Local");
    touch(
      path.join(local, "Microsoft", "Edge", "User Data", "Default", "Network", "Cookies"),
      1_000
    );
    const windows = discoverBrowserCookieSources({
      platform: "win32",
      homeDir: home,
      env: { LOCALAPPDATA: local, APPDATA: path.join(home, "Roaming") }
    });
    expect(windows.map((s) => [s.id, s.bundleId])).toEqual([["edge:Default", undefined]]);
  });
});

describe("BrowserCookieImporter", () => {
  const chrome: BrowserCookieSource = {
    id: "chrome:Default",
    browser: "chrome",
    browserName: "Google Chrome",
    profileName: "",
    engine: "chromium",
    cookiesPath: "/x",
    lastUsedMs: 1
  };

  it("scans to per-site counts and hands over only the chosen sites, once", async () => {
    const importer = new BrowserCookieImporter({
      discover: () => [chrome],
      read: async () => ({
        cookies: [cookie(".github.com", "a"), cookie("github.com", "b"), cookie(".bank.com")],
        unreadable: 2
      })
    });
    const scan = await importer.scan("chrome:Default");
    expect(scan.sites).toEqual([
      { site: "github.com", cookies: 2 },
      { site: "bank.com", cookies: 1 }
    ]);
    expect(scan.unreadable).toBe(2);
    expect(JSON.stringify(scan)).not.toContain('"value"');
    expect(importer.take(scan.token, ["github.com"]).map((c) => c.name)).toEqual(["a", "b"]);
    expect(() => importer.take(scan.token, ["github.com"])).toThrow(/expired/);
  });

  it("refuses an unknown source and an expired scan", async () => {
    let now = 0;
    const importer = new BrowserCookieImporter({
      discover: () => [chrome],
      read: async () => ({ cookies: [cookie(".a.com")], unreadable: 0 }),
      now: () => now
    });
    await expect(importer.scan("firefox:x")).rejects.toMatchObject({ code: "no_source" });
    const scan = await importer.scan("chrome:Default");
    now += 11 * 60_000;
    expect(() => importer.take(scan.token, ["a.com"])).toThrow(/expired/);
  });
});
