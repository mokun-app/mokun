/**
 * The stage a film page declares, read in the page, and the export that follows it: a 9:16 page is
 * recorded portrait, a 1:1 page square, a landscape page at its stage's size, a stage-less page at the default frame.
 */

import { existsSync } from "node:fs";
import { createRequire } from "node:module";

import { afterAll, describe, expect, it } from "vitest";

import { measureFilmStage, resolveFilmViewport } from "./artifact-film-viewport.js";
import { exportHtmlVideo, resetVideoExportFormats } from "./artifact-video.js";
import { disposeAllWarmBrowsers } from "../browser-verify/warm-session.js";

function chromiumAvailable(): boolean {
  try {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false; // playwright not installed in this checkout
  }
}

afterAll(async () => {
  await disposeAllWarmBrowsers();
  resetVideoExportFormats();
});

/** The starter's way: the size lives in two custom properties, the stage fills them, a script scales it to the window. */
const stageByProperties = (w: number, h: number): string => `<!doctype html><html data-duration="1">
<style>:root{--stage-w:${w}px;--stage-h:${h}px}
html,body{margin:0;height:100%;overflow:hidden;background:#000}
#stage{position:absolute;left:0;top:0;width:var(--stage-w);height:var(--stage-h);transform-origin:0 0;background:#246}</style>
<div id="stage" data-mokun-stage><p style="color:#fff">Quarterly numbers</p></div>
<script>
const stage = document.getElementById("stage");
const fit = () => { const k = Math.min(innerWidth / stage.offsetWidth, innerHeight / stage.offsetHeight);
  stage.style.transform = "scale(" + k + ")"; };
addEventListener("resize", fit); fit();
</script></html>`;

/** The clip templates' way: size attributes on a block that is as wide as the window. */
const stageByAttributes = (w: number, h: number): string => `<!doctype html><html data-duration="1">
<style>html,body{margin:0;height:100%;overflow:hidden}#film{position:relative}
#c{display:block;max-width:100vw;max-height:100vh}</style>
<div id="film" data-mokun-stage data-width="${w}" data-height="${h}">
<canvas id="c" width="${w}" height="${h}"></canvas></div></html>`;

const canvasFilm = (w: number, h: number): string => `<!doctype html><html data-duration="1">
<style>html,body{margin:0;background:#000}canvas{display:block;width:100vw;height:100vh}</style>
<canvas width="${w}" height="${h}"></canvas></html>`;

const PLAIN_PAGE = `<!doctype html><html data-duration="1"><body><h1>Release notes</h1>
<canvas width="300" height="300"></canvas></body></html>`;

/** Width and height of a GIF from its logical screen descriptor. */
function gifSize(bytes: Buffer): { width: number; height: number } {
  expect(bytes.subarray(0, 6).toString("latin1")).toBe("GIF89a");
  return { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
}

describe.skipIf(!chromiumAvailable())("the stage of a film page (Chromium)", () => {
  it("reads the stage from each way a page declares it", async () => {
    expect(await measureFilmStage({ html: stageByProperties(1080, 1920) })).toEqual({
      w: 1080,
      h: 1920
    });
    expect(await measureFilmStage({ html: stageByAttributes(1080, 1080) })).toEqual({
      w: 1080,
      h: 1080
    });
    expect(await measureFilmStage({ html: canvasFilm(1080, 1920) })).toEqual({ w: 1080, h: 1920 });
    expect(await measureFilmStage({ html: stageByProperties(1920, 1080) })).toEqual({
      w: 1920,
      h: 1080
    });
  }, 300_000);

  it("declares no stage for an ordinary page", async () => {
    expect(await measureFilmStage({ html: PLAIN_PAGE })).toBeNull();
    expect(await resolveFilmViewport({ html: PLAIN_PAGE })).toEqual({ width: 1280, height: 800 });
  }, 120_000);

  it("resolves the viewport from the stage unless a device is asked", async () => {
    expect(await resolveFilmViewport({ html: stageByProperties(1080, 1920) })).toEqual({
      width: 720,
      height: 1280
    });
    expect(await resolveFilmViewport({ html: stageByAttributes(1920, 1080) })).toEqual({
      width: 1280,
      height: 720
    });
    expect(
      await resolveFilmViewport({ html: stageByProperties(1080, 1920), device: "phone" })
    ).toEqual({ width: 390, height: 844 });
  }, 300_000);

  it("exports a 9:16 page portrait and a 1:1 page square", async () => {
    const portrait = await exportHtmlVideo(stageByProperties(1080, 1920), "gif", process.cwd(), {
      duration: 0.2,
      fps: 5
    });
    if (!portrait.ok) throw new Error(portrait.message);
    expect(gifSize(portrait.body)).toEqual({ width: 720, height: 1280 });

    const square = await exportHtmlVideo(stageByAttributes(1080, 1080), "gif", process.cwd(), {
      duration: 0.2,
      fps: 5
    });
    if (!square.ok) throw new Error(square.message);
    expect(gifSize(square.body)).toEqual({ width: 1010, height: 1010 });

    const plain = await exportHtmlVideo(PLAIN_PAGE, "gif", process.cwd(), {
      duration: 0.2,
      fps: 5
    });
    if (!plain.ok) throw new Error(plain.message);
    expect(gifSize(plain.body)).toEqual({ width: 1280, height: 800 });
  }, 600_000);
});
