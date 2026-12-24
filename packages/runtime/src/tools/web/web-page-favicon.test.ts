import { describe, expect, it } from "vitest";

import { faviconDataUrl } from "../browser-pane/browser-pane-favicon-image.js";
import { declaredIconHrefs } from "../page-declared-icons.js";
import { createPageFavicons, sameOriginCandidates, type IconFetch } from "./web-page-favicon.js";

const png = new Uint8Array(24);
png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

function recordingFetch(bodies: Record<string, Uint8Array>): {
  asked: string[];
  fetch: IconFetch;
} {
  const asked: string[] = [];
  return {
    asked,
    fetch: async (href) => {
      asked.push(href);
      return bodies[href] ?? null;
    }
  };
}

describe("declaredIconHrefs", () => {
  it("lists icon links before touch icons, resolved against the page, without mask icons", () => {
    const html = `<!doctype html><html><head>
      <link rel="apple-touch-icon" href="/touch.png">
      <link rel="mask-icon" href="/mask.svg">
      <link rel="stylesheet" href="/site.css">
      <link rel="shortcut icon" href="img/fav.png">
      </head><body>Hi</body></html>`;
    expect(declaredIconHrefs(html, "https://docs.example.org/guide/start")).toEqual([
      "https://docs.example.org/guide/img/fav.png",
      "https://docs.example.org/touch.png"
    ]);
  });

  it("finds nothing in a page without icon links", () => {
    expect(declaredIconHrefs("<p>plain</p>", "https://example.org/")).toEqual([]);
  });
});

describe("sameOriginCandidates", () => {
  it("keeps the page's own origin and inline icons, then its favicon.ico", () => {
    expect(
      sameOriginCandidates({
        finalUrl: "https://shop.example.com/item/4",
        icons: [
          "https://cdn.example-static.net/fav.png",
          "https://shop.example.com/fav-32.png",
          "data:image/png;base64,AAAA"
        ]
      })
    ).toEqual([
      "https://shop.example.com/fav-32.png",
      "data:image/png;base64,AAAA",
      "https://shop.example.com/favicon.ico"
    ]);
  });

  it("has nothing for a page that is no web address", () => {
    expect(sameOriginCandidates({ finalUrl: "file:///tmp/page.html" })).toEqual([]);
  });
});

describe("createPageFavicons", () => {
  it("returns the first raster icon and never asks another site", async () => {
    const { asked, fetch } = recordingFetch({
      "https://news.example.org/logo.svg": svg,
      "https://news.example.org/favicon.ico": png
    });
    const favicon = createPageFavicons(fetch);
    const icon = await favicon({
      finalUrl: "https://news.example.org/story/1",
      icons: ["https://news.example.org/logo.svg", "https://cdn.example.net/icon.png"]
    });
    expect(icon).toBe(faviconDataUrl(png));
    expect(asked).toEqual([
      "https://news.example.org/logo.svg",
      "https://news.example.org/favicon.ico"
    ]);
  });

  it("asks once per site, also when the site has no icon", async () => {
    const { asked, fetch } = recordingFetch({});
    const favicon = createPageFavicons(fetch);
    expect(await favicon({ finalUrl: "https://plain.example.org/a" })).toBeNull();
    expect(await favicon({ finalUrl: "https://plain.example.org/b" })).toBeNull();
    expect(asked).toEqual(["https://plain.example.org/favicon.ico"]);
  });

  it("does not wait past its budget, and the late icon serves the next page", async () => {
    let release: (bytes: Uint8Array) => void = () => {};
    const fetch: IconFetch = () =>
      new Promise((resolve) => {
        release = resolve;
      });
    const favicon = createPageFavicons(fetch, 5);
    expect(await favicon({ finalUrl: "https://slow.example.org/a" })).toBeNull();
    release(png);
    expect(await favicon({ finalUrl: "https://slow.example.org/b" })).toBe(faviconDataUrl(png));
  });
});
