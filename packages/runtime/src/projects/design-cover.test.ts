import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { designProjectCover, newestProjectPage } from "./design-cover.js";

function page(root: string, session: string, rel: string, mtime: number): string {
  const abs = path.join(root, "chats", session, rel);
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, `<html><head><title>${rel}</title></head></html>`);
  utimesSync(abs, mtime, mtime);
  return abs;
}

describe("design project cover", () => {
  it("picks the newest page across the project's chats", () => {
    const root = makeTempDirSync("mokun-cover-");
    expect(newestProjectPage(root)).toBeNull();
    page(root, "sess-a", "artifacts/old/old.html", 1_000);
    page(root, "sess-b", "artifacts/new/new.html", 2_000);
    mkdirSync(path.join(root, "chats", "not a session"), { recursive: true });
    expect(newestProjectPage(root)).toMatchObject({
      sessionId: "sess-b",
      page: { ref: "artifacts/new/new.html" }
    });
  });

  it("renders once per page version and serves the cache after that", async () => {
    const root = makeTempDirSync("mokun-cover-");
    const abs = page(root, "sess-a", "artifacts/deck/deck.html", 1_000);
    const raster = vi.fn(async () => Buffer.from([0xff, 0xd8, 0x01]));

    const first = await designProjectCover(root, raster);
    expect(first).toMatchObject({ ref: "artifacts/deck/deck.html", sessionId: "sess-a" });
    expect(Buffer.from(first!.jpegBase64, "base64")[0]).toBe(0xff);
    expect(raster).toHaveBeenCalledWith(
      expect.stringContaining("<html>"),
      expect.objectContaining({
        baseDir: path.dirname(abs),
        type: "jpeg"
      })
    );

    await designProjectCover(root, raster);
    expect(raster).toHaveBeenCalledTimes(1);

    utimesSync(abs, 3_000, 3_000);
    await designProjectCover(root, raster);
    expect(raster).toHaveBeenCalledTimes(2);
  });

  it("returns null without Chromium and leaves no cache", async () => {
    const root = makeTempDirSync("mokun-cover-");
    page(root, "sess-a", "artifacts/x/x.html", 1_000);
    expect(await designProjectCover(root, async () => null)).toBeNull();
    const raster = vi.fn(async () => Buffer.from([1]));
    await designProjectCover(root, raster);
    expect(raster).toHaveBeenCalledTimes(1);
  });

  it("redraws when a stylesheet or design-system file the page links changes", async () => {
    const root = makeTempDirSync("mokun-cover-");
    const abs = page(root, "sess-a", "artifacts/site/index.html", 1_000);
    writeFileSync(
      abs,
      [
        "<html><head><title>Site</title>",
        '<link rel="stylesheet" href="design-system/tokens.css?v=2">',
        "<link href='theme.css' rel='stylesheet'>",
        '<link rel="icon" href="icon.png">',
        '<link rel="stylesheet" href="https://cdn.example.test/remote.css">',
        "</head></html>"
      ].join("")
    );
    utimesSync(abs, 1_000, 1_000);
    const tokens = path.join(path.dirname(abs), "design-system", "tokens.css");
    const theme = path.join(path.dirname(abs), "theme.css");
    const icon = path.join(path.dirname(abs), "icon.png");
    mkdirSync(path.dirname(tokens), { recursive: true });
    writeFileSync(tokens, ":root{--accent:#c60}");
    writeFileSync(theme, "body{margin:0}");
    writeFileSync(icon, "png");
    for (const file of [tokens, theme, icon]) utimesSync(file, 1_000, 1_000);
    const raster = vi.fn(async () => Buffer.from([0xff, 0xd8, 0x01]));

    await designProjectCover(root, raster);
    await designProjectCover(root, raster);
    expect(raster).toHaveBeenCalledTimes(1);

    utimesSync(tokens, 2_000, 2_000);
    await designProjectCover(root, raster);
    expect(raster).toHaveBeenCalledTimes(2);

    writeFileSync(theme, "body{margin:8px;padding:1px}");
    await designProjectCover(root, raster);
    expect(raster).toHaveBeenCalledTimes(3);

    // Not a stylesheet: the cover ignores it.
    utimesSync(icon, 3_000, 3_000);
    await designProjectCover(root, raster);
    expect(raster).toHaveBeenCalledTimes(3);
  });
});
