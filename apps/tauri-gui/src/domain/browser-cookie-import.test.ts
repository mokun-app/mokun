import { describe, expect, it } from "vitest";

import {
  cookieSourceTitle,
  filterCookieSites,
  readBrowserCookieAnswer
} from "./browser-cookie-import.js";

describe("browser cookie import answers", () => {
  it("decodes sources, a scan and the import result", () => {
    const answer = readBrowserCookieAnswer({
      success: true,
      sources: [
        {
          id: "chrome:Default",
          browser: "chrome",
          browserName: "Google Chrome",
          profileName: "Mein Chrome"
        },
        { browser: "no id" }
      ],
      status: { persist: true, persistAvailable: true, cookies: 3, sites: 1 },
      token: "t1",
      sites: [{ site: "github.com", cookies: 4 }, { cookies: 1 }],
      unreadable: 2,
      imported: { cookies: 4, sites: 1 }
    });
    expect(answer).toMatchObject({
      ok: true,
      reason: null,
      token: "t1",
      unreadable: 2,
      imported: { cookies: 4, sites: 1 },
      status: { persist: true, persistAvailable: true, cookies: 3, sites: 1 }
    });
    expect(answer.sources.map(cookieSourceTitle)).toEqual(["Google Chrome — Mein Chrome"]);
    expect(answer.sites).toEqual([{ site: "github.com", cookies: 4 }]);
  });

  it("keeps the runtime's own refusal", () => {
    expect(
      readBrowserCookieAnswer({ success: false, code: "keychain_denied", error: "Locked." })
    ).toMatchObject({ ok: false, code: "keychain_denied", reason: "Locked." });
    expect(readBrowserCookieAnswer(null).ok).toBe(false);
  });

  it("filters sites by name", () => {
    const sites = [
      { site: "github.com", cookies: 1 },
      { site: "bank.com", cookies: 1 }
    ];
    expect(filterCookieSites(sites, " GIT ")).toEqual([{ site: "github.com", cookies: 1 }]);
    expect(filterCookieSites(sites, "")).toHaveLength(2);
  });
});
