import { describe, expect, it, vi } from "vitest";
import { faviconDataUrl } from "./browser-pane-favicon-image.js";
import { BrowserPaneFavicons, pickFavicon, type FaviconPage } from "./browser-pane-favicons.js";

const png = (size = 60): Uint8Array => {
  const out = new Uint8Array(size);
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return out;
};
const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>");

function fakePage(
  files: Record<string, Uint8Array>,
  options: {
    url?: string;
    declared?: () => string[];
    rasterize?: FaviconPage["rasterize"];
  } = {}
): FaviconPage & { fetched: string[] } {
  const fetched: string[] = [];
  return {
    fetched,
    url: () => options.url ?? "https://shop.test/cart",
    declared: async () => options.declared?.() ?? [],
    fetch: async (href) => {
      fetched.push(href);
      return files[href] ?? null;
    },
    rasterize: options.rasterize ?? (async () => null)
  };
}

describe("pickFavicon", () => {
  it("takes the first declared icon that is a small raster, judged by its bytes", async () => {
    const page = fakePage({
      "https://shop.test/a.png": new TextEncoder().encode("<html>login</html>"),
      "https://shop.test/b.png": png(FAVICON_TOO_BIG),
      "https://shop.test/c.png": png()
    });
    const picked = await pickFavicon(page, [
      "https://shop.test/a.png",
      "https://shop.test/b.png",
      "https://shop.test/c.png"
    ]);
    expect(picked).toBe(faviconDataUrl(png()));
    expect(page.fetched).toHaveLength(3);
  });

  it("drops an SVG when nothing can rasterize it", async () => {
    const page = fakePage({ "https://shop.test/i.svg": svg });
    expect(await pickFavicon(page, ["https://shop.test/i.svg"])).toBeNull();
  });

  it("offers the rasterized PNG of an SVG, trying the smaller edge when the first is too large", async () => {
    const edges: number[] = [];
    const page = fakePage(
      { "https://shop.test/i.svg": svg },
      {
        rasterize: async (_svg, edge) => {
          edges.push(edge);
          return edge === 64 ? png(FAVICON_TOO_BIG) : png(80);
        }
      }
    );
    expect(await pickFavicon(page, ["https://shop.test/i.svg"])).toBe(faviconDataUrl(png(80)));
    expect(edges).toEqual([64, 32]);
  });

  it("reads an inline data icon without a request and never fetches other schemes", async () => {
    const page = fakePage({});
    const inline = `data:image/png;base64,${Buffer.from(png()).toString("base64")}`;
    expect(await pickFavicon(page, ["javascript:alert(1)", "file:///etc/hosts", inline])).toBe(
      faviconDataUrl(png())
    );
    expect(page.fetched).toEqual([]);
  });

  it("survives a candidate that throws", async () => {
    const page = fakePage({ "https://shop.test/ok.png": png() });
    page.fetch = vi.fn(async (href: string) => {
      if (href.endsWith("bad.png")) throw new Error("page closed");
      return png();
    });
    expect(await pickFavicon(page, ["https://shop.test/bad.png", "https://shop.test/ok.png"])).toBe(
      faviconDataUrl(png())
    );
  });
});

const FAVICON_TOO_BIG = 9_000;

describe("BrowserPaneFavicons", () => {
  function setup() {
    const icons = new Map<string, string>();
    const visits = {
      setFavicon: vi.fn((url: string, icon: string) => {
        const origin = new URL(url).origin;
        if (icons.get(origin) === icon) return false;
        icons.set(origin, icon);
        return true;
      })
    };
    const changed = vi.fn();
    return { favicons: new BrowserPaneFavicons(visits, changed), visits, changed };
  }

  it("falls back to /favicon.ico and asks once per origin while the declared list stays", async () => {
    const { favicons, visits, changed } = setup();
    const page = fakePage({ "https://shop.test/favicon.ico": png() });
    await favicons.resolve(page);
    await favicons.resolve(page);
    await favicons.resolve(
      fakePage({ "https://shop.test/favicon.ico": png() }, { url: "https://shop.test/other" })
    );
    expect(page.fetched).toEqual(["https://shop.test/favicon.ico"]);
    expect(visits.setFavicon).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("asks again when the declared icon changes, and stays quiet when the icon is the same", async () => {
    const { favicons, changed } = setup();
    let declared = ["https://shop.test/v1.png"];
    const files = { "https://shop.test/v1.png": png(), "https://shop.test/v2.png": png() };
    const page = fakePage(files, { declared: () => declared });
    await favicons.resolve(page);
    declared = ["https://shop.test/v2.png"];
    await favicons.resolve(page);
    expect(page.fetched).toEqual(["https://shop.test/v1.png", "https://shop.test/v2.png"]);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("ignores pages that have no icon: files, blank tabs and error pages", async () => {
    const { favicons, visits } = setup();
    for (const url of ["file:///tmp/a.html", "about:blank", "chrome-error://chromewebdata/"]) {
      const page = fakePage({}, { url });
      await favicons.resolve(page);
      expect(page.fetched).toEqual([]);
    }
    expect(visits.setFavicon).not.toHaveBeenCalled();
  });

  it("leaves a page without an icon when reading it fails", async () => {
    const { favicons, visits } = setup();
    const page = fakePage({});
    page.declared = async () => {
      throw new Error("navigated away");
    };
    await expect(favicons.resolve(page)).resolves.toBeUndefined();
    expect(visits.setFavicon).not.toHaveBeenCalled();
  });
});
