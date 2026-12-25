import { describe, expect, it } from "vitest";
import {
  FAVICON_MAX_BYTES,
  faviconDataUrl,
  isFaviconDataUrl,
  sniffFavicon
} from "./favicon-image.js";
import { faviconOriginKey } from "../tools/browser-pane/browser-pane-favicon-origin.js";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const bytes = (head: number[], length = head.length): Uint8Array => {
  const out = new Uint8Array(length);
  out.set(head);
  return out;
};
const text = (value: string): Uint8Array => new TextEncoder().encode(value);

describe("favicon bytes", () => {
  it("are recognised by their leading bytes", () => {
    expect(sniffFavicon(bytes(PNG))).toEqual({ kind: "raster", mime: "image/png" });
    expect(sniffFavicon(bytes([0, 0, 1, 0, 2, 0]))).toEqual({
      kind: "raster",
      mime: "image/x-icon"
    });
    expect(sniffFavicon(bytes([0xff, 0xd8, 0xff, 0xe0]))).toEqual({
      kind: "raster",
      mime: "image/jpeg"
    });
    expect(sniffFavicon(text("GIF89a......"))).toEqual({ kind: "raster", mime: "image/gif" });
    expect(sniffFavicon(text("RIFF\0\0\0\0WEBPVP8 "))).toEqual({
      kind: "raster",
      mime: "image/webp"
    });
    expect(
      sniffFavicon(text('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"/>'))
    ).toEqual({
      kind: "svg"
    });
  });

  it("refuse markup, scripts and empty icon files", () => {
    expect(sniffFavicon(text("<!doctype html><html><body>404</body></html>"))).toBeNull();
    expect(sniffFavicon(text("<script>alert(1)</script>"))).toBeNull();
    expect(sniffFavicon(bytes([0, 0, 1, 0, 0, 0]))).toBeNull();
    expect(sniffFavicon(new Uint8Array())).toBeNull();
  });

  it("become a data URL only as a raster within the size cap", () => {
    expect(faviconDataUrl(bytes(PNG, 100))).toMatch(/^data:image\/png;base64,/);
    expect(faviconDataUrl(bytes(PNG, FAVICON_MAX_BYTES))).not.toBeNull();
    expect(faviconDataUrl(bytes(PNG, FAVICON_MAX_BYTES + 1))).toBeNull();
    expect(faviconDataUrl(text("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
  });

  it("re-check a stored data URL", () => {
    const good = faviconDataUrl(bytes(PNG, 40))!;
    expect(isFaviconDataUrl(good)).toBe(true);
    expect(isFaviconDataUrl("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=")).toBe(false);
    expect(isFaviconDataUrl("https://a.test/favicon.ico")).toBe(false);
    expect(
      isFaviconDataUrl(`data:image/png;base64,${Buffer.from("not an image").toString("base64")}`)
    ).toBe(false);
    expect(isFaviconDataUrl(`data:image/png;base64,${"A".repeat(20_000)}`)).toBe(false);
    expect(isFaviconDataUrl(42)).toBe(false);
  });
});

describe("favicon origin key", () => {
  it("is the origin of a web page, loopback spellings of a dev server as one", () => {
    expect(faviconOriginKey("https://example.com/x?y=1")).toBe("https://example.com");
    expect(faviconOriginKey("http://localhost:5173/")).toBe(
      faviconOriginKey("http://127.0.0.1:5173/a")
    );
    expect(faviconOriginKey("file:///tmp/a.html")).toBeNull();
    expect(faviconOriginKey("about:blank")).toBeNull();
  });
});
