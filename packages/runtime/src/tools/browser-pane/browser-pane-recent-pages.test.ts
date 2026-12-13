import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import {
  RECENT_PAGES_MAX,
  createRecentPagesStore,
  mergeRecentPages
} from "./browser-pane-recent-pages.js";
import { BrowserPaneVisits } from "./browser-pane-visits.js";

describe("mergeRecentPages", () => {
  it("keeps the newer visit of an address and stays bounded, oldest first", () => {
    const merged = mergeRecentPages(
      [{ url: "https://a.test/", title: "Old", at: 1 }],
      [
        { url: "https://a.test/", title: "New", at: 5 },
        { url: "https://b.test/", title: "", at: 3 }
      ]
    );
    expect(merged).toEqual([
      { url: "https://b.test/", title: "", at: 3 },
      { url: "https://a.test/", title: "New", at: 5 }
    ]);
    const many = Array.from({ length: RECENT_PAGES_MAX + 20 }, (_, at) => ({
      url: `https://site.test/${at}`,
      title: "",
      at
    }));
    expect(mergeRecentPages([], many)).toHaveLength(RECENT_PAGES_MAX);
  });
});

describe("persistent visits", () => {
  it("survive a restart and are per project", () => {
    const configDir = makeTempDirSync("recent-config-");
    const projectA = makeTempDirSync("recent-a-");
    const projectB = makeTempDirSync("recent-b-");
    let clock = 100;
    const first = new BrowserPaneVisits(createRecentPagesStore(configDir, projectA), () => clock++);
    first.note("https://a.test/docs", "Docs");
    first.note("about:blank", "");
    first.add("https://a.test/docs", "");

    const reopened = new BrowserPaneVisits(createRecentPagesStore(configDir, projectA));
    expect(reopened.recent(10)).toEqual([{ url: "https://a.test/docs", title: "Docs", at: 101 }]);
    expect(new BrowserPaneVisits(createRecentPagesStore(configDir, projectB)).recent(10)).toEqual(
      []
    );
  });

  it("show what another pane of the project visited since", () => {
    const configDir = makeTempDirSync("recent-config-");
    const project = makeTempDirSync("recent-p-");
    let clock = 1;
    const one = new BrowserPaneVisits(createRecentPagesStore(configDir, project), () => clock++);
    const two = new BrowserPaneVisits(createRecentPagesStore(configDir, project), () => clock++);
    one.note("https://one.test/", "One");
    two.note("https://two.test/", "Two");
    expect(one.recent(10).map((page) => page.url)).toEqual([
      "https://two.test/",
      "https://one.test/"
    ]);
  });

  it("write nothing without a store (incognito)", () => {
    const configDir = makeTempDirSync("recent-config-");
    const visits = new BrowserPaneVisits();
    visits.note("https://secret.test/", "Secret");
    expect(visits.persists).toBe(false);
    expect(visits.recent(10)).toHaveLength(1);
    expect(existsSync(path.join(configDir, "browser-recent-pages.json"))).toBe(false);
    expect(readdirSync(configDir)).toEqual([]);
  });
});

describe("favicons of visits", () => {
  const icon = `data:image/png;base64,${Buffer.from(
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
  ).toString("base64")}`;

  it("persist with the recent page, show on every page of the origin and come back after a restart", () => {
    const configDir = makeTempDirSync("recent-config-");
    const project = makeTempDirSync("recent-fav-");
    let clock = 10;
    const visits = new BrowserPaneVisits(createRecentPagesStore(configDir, project), () => clock++);
    visits.note("https://a.test/one", "One");
    visits.note("https://a.test/two", "Two");
    visits.note("https://b.test/", "B");
    expect(visits.setFavicon("https://a.test/one", icon)).toBe(true);
    expect(visits.setFavicon("https://a.test/two", icon)).toBe(false);

    expect(visits.recent(10).map((page) => [page.url, page.favicon])).toEqual([
      ["https://b.test/", undefined],
      ["https://a.test/two", icon],
      ["https://a.test/one", icon]
    ]);

    const reopened = new BrowserPaneVisits(createRecentPagesStore(configDir, project));
    expect(reopened.faviconOf("https://a.test/anything")).toBe(icon);
    expect(reopened.faviconOf("https://b.test/")).toBeUndefined();
    expect(reopened.recent(10).filter((page) => page.favicon)).toHaveLength(2);
    expect(
      createRecentPagesStore(configDir, project)
        .load()
        .filter((page) => page.favicon)
    ).toHaveLength(1);
  });

  it("keep the icon on a revisit and drop a stored value that is no accepted raster", () => {
    const configDir = makeTempDirSync("recent-config-");
    const project = makeTempDirSync("recent-fav-");
    const store = createRecentPagesStore(configDir, project);
    const visits = new BrowserPaneVisits(store);
    visits.note("https://a.test/", "A");
    visits.setFavicon("https://a.test/", icon);
    visits.note("https://a.test/", "A, renamed");
    expect(store.load()[0]).toMatchObject({ title: "A, renamed", favicon: icon });
    store.save([
      { url: "https://svg.test/", title: "", at: 1, favicon: "data:image/svg+xml;base64,AAAA" }
    ]);
    expect(store.load().find((page) => page.url === "https://svg.test/")?.favicon).toBeUndefined();
  });

  it("are not offered for local files", () => {
    const visits = new BrowserPaneVisits();
    visits.note("file:///tmp/a.html", "Local");
    expect(visits.setFavicon("file:///tmp/a.html", icon)).toBe(false);
    expect(visits.faviconOf("file:///tmp/a.html")).toBeUndefined();
  });
});
