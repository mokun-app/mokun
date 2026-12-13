import { describe, expect, it, vi } from "vitest";

import { captureRequestPolicy } from "./render-network.js";

describe("captureRequestPolicy", () => {
  const sharedHost = vi.fn(async (host: string) => host === "fonts.brand-cdn.example");
  const policy = captureRequestPolicy({ pageOrigin: "https://brand.example", sharedHost });
  const ask = (url: string, type: string) => Promise.resolve(policy(new URL(url), type));

  it("admits the page's own origin for page, scripts, data and images", async () => {
    for (const type of ["document", "stylesheet", "script", "font", "image", "fetch", "xhr"]) {
      expect(await ask("https://brand.example/a", type)).toBe(true);
    }
    expect(await ask("https://brand.example/a", "websocket")).toBe(false);
    expect(await ask("http://brand.example/a", "document")).toBe(false);
  });

  it("admits only styles and fonts from a shared host the guard accepts, asking once per host", async () => {
    expect(await ask("https://fonts.brand-cdn.example/a.css", "stylesheet")).toBe(true);
    expect(await ask("https://fonts.brand-cdn.example/b.woff2", "font")).toBe(true);
    expect(await ask("https://fonts.brand-cdn.example/t.js", "script")).toBe(false);
    expect(await ask("https://fonts.brand-cdn.example/i.png", "image")).toBe(false);
    expect(sharedHost).toHaveBeenCalledTimes(1);
  });

  it("blocks other hosts, plain http styles and iframes", async () => {
    expect(await ask("https://tracker.example/s.css", "stylesheet")).toBe(false);
    expect(await ask("http://fonts.brand-cdn.example/a.css", "stylesheet")).toBe(false);
    expect(await ask("https://fonts.brand-cdn.example/frame", "document")).toBe(false);
  });

  it("keeps the viewer's library hosts", async () => {
    expect(await ask("https://cdnjs.cloudflare.com/ajax/libs/x/1/x.js", "script")).toBe(true);
  });
});
