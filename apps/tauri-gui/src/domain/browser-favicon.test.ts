import { describe, expect, it } from "vitest";
import { LETTER_TINTS, letterTint, readFavicon, tileLetter } from "./browser-favicon.js";
import { readBrowserLaunchpad } from "./browser-launchpad.js";
import { readBrowserPane } from "./browser-pane.js";

const PNG = "data:image/png;base64,iVBORw0KGgo=";

describe("readFavicon", () => {
  it("takes inline raster images only", () => {
    for (const type of ["png", "x-icon", "vnd.microsoft.icon", "jpeg", "gif", "webp"]) {
      expect(readFavicon(`data:image/${type};base64,AAAA`)).toBeDefined();
    }
    expect(readFavicon("data:image/svg+xml;base64,AAAA")).toBeUndefined();
    expect(readFavicon("https://example.org/favicon.ico")).toBeUndefined();
    expect(readFavicon("data:image/png;base64,AA<script>")).toBeUndefined();
    expect(readFavicon(`data:image/png;base64,${"A".repeat(13_000)}`)).toBeUndefined();
    expect(readFavicon(42)).toBeUndefined();
  });

  it("is decoded on tabs, servers and recent pages and dropped when unsafe", () => {
    const pane = readBrowserPane({
      url: "http://x.test/",
      tabs: [
        { id: "a", favicon: PNG },
        { id: "b", favicon: "javascript:1" }
      ]
    });
    expect(pane?.tabs.map((tab) => tab.favicon)).toEqual([PNG, undefined]);
    const pad = readBrowserLaunchpad({
      success: true,
      servers: [{ url: "http://localhost:1/", port: 1, favicon: PNG }],
      recent: [
        { url: "http://a.test/", favicon: PNG },
        { url: "http://b.test/", favicon: "data:image/svg+xml;base64,AAAA" }
      ]
    });
    expect(pad?.servers[0]?.favicon).toBe(PNG);
    expect(pad?.recent.map((page) => page.favicon)).toEqual([PNG, undefined]);
  });
});

describe("letter tiles", () => {
  it("tints a host the same way every time, from the set", () => {
    expect(letterTint("docs.example.org")).toBe(letterTint("DOCS.example.org"));
    for (const host of ["a.test", "b.test", "localhost:5173", "x.example"]) {
      expect(LETTER_TINTS).toContain(letterTint(host));
    }
    const spread = new Set(Array.from({ length: 40 }, (_, i) => letterTint(`h${i}.test`)));
    expect(spread.size).toBeGreaterThan(3);
  });

  it("takes the title's first letter, else the address's", () => {
    expect(tileLetter(" pricing", "x")).toBe("P");
    expect(tileLetter("", "docs.test")).toBe("D");
    expect(tileLetter("😀 fun", "x")).toBe("😀");
  });
});
