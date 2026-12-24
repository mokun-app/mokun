/**
 * The film check on pages that fail the way live Design films did: a timeline that replaces the CSS
 * transform that centres an element, text that leaves the stage (quoted in the stage's pixels), and a
 * contact sheet whose tiles show the stage and not the window around it.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { composeFilmSheet } from "./artifact-film-sheet.js";
import { checkMotionPage } from "./artifact-motion-check.js";
import { parseStageBox } from "./artifact-motion-geometry.js";
import { STAGE_BOX_SCRIPT } from "./artifact-motion-probe.js";
import { captureArtifactStills } from "./artifact-stills.js";
import { disposeAllWarmBrowsers } from "../browser-verify/warm-session.js";
import { withFilmEvidence } from "../definitions/handlers/artifact-film-handlers.js";

function chromiumAvailable(): boolean {
  try {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

afterAll(async () => {
  await disposeAllWarmBrowsers();
});

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../..");
const ANIME_UMD = path.join(
  REPO_ROOT,
  ".cache/design-pack/animejs/2c9cf8ea00329f6768c7d7902252ed977d75ce42/dist/bundles/anime.umd.min.js"
);
const MOTION_KIT = path.join(REPO_ROOT, "packages/runtime/design-pack/parts/motion-kit.js");

function kitDir(): string {
  const dir = makeTempDirSync("mokun-stage-kit-");
  mkdirSync(path.join(dir, "vendor"));
  writeFileSync(path.join(dir, "vendor/anime.umd.min.js"), readFileSync(ANIME_UMD));
  writeFileSync(path.join(dir, "vendor/motion-kit.js"), readFileSync(MOTION_KIT));
  return dir;
}

/** A dot placed by `place` (CSS for #dot) that the timeline scales; `wrap` puts it in a centred wrapper. */
function dotPage(place: string, wrap = false): string {
  const dot = `<div id="dot"></div>`;
  return `<!doctype html><style>
body{margin:0;background:#101018}
#wrap{position:absolute;left:50%;top:50%;width:40px;height:40px;transform:translate(-50%,-50%)}
#dot{width:40px;height:40px;background:#fff;${place}}</style>
${wrap ? `<div id="wrap">${dot}</div>` : dot}
<script src="vendor/anime.umd.min.js"></script><script src="vendor/motion-kit.js"></script>
<script>
const tl = anime.createTimeline({ autoplay: false });
tl.add("#dot", { scale: [1, 2], duration: 1000, ease: "linear" }, 0);
MokunMotion.register(tl);
</script>`;
}

/** A 1920x1080 stage scaled to the 1280x800 window; the title starts `top` px down the stage. */
function stagePage(top: number, marked = true): string {
  return `<!doctype html><html data-duration="2"><style>
html,body{margin:0;height:100%;background:#000}
body{display:flex;align-items:center;justify-content:center;overflow:hidden}
#stage{position:relative;flex:none;width:1920px;height:1080px;background:#123;transform:scale(0.666667)}
h1{position:absolute;left:200px;top:${top}px;margin:0;font:700 60px sans-serif;color:#fff;white-space:nowrap}
</style><div id="stage"${marked ? " data-mokun-stage" : ""}><h1>Harbour lights tonight</h1></div>`;
}

/** A 1920x1080 world tilted in perspective inside the window, with a title and no marked stage. */
function worldPage(): string {
  return `<!doctype html><html data-duration="2"><style>
html,body{margin:0;height:100%;background:#000;overflow:hidden}
#world{position:absolute;left:0;top:0;width:1920px;height:1080px;background:#123;transform-origin:0 0;transform:perspective(1400px) rotateY(-22deg) scale(0.7)}
h1{position:absolute;left:700px;top:400px;margin:0;font:700 60px sans-serif;color:#fff;white-space:nowrap}
</style><div id="world"><h1>Harbour lights tonight</h1></div>`;
}

const codes = (found: Array<{ code: string }>): string[] => found.map((finding) => finding.code);

describe.skipIf(!chromiumAvailable() || !existsSync(ANIME_UMD))(
  "a timeline against the CSS transform (Chromium)",
  () => {
    it("names the element whose centring transform the timeline replaces", async () => {
      const result = await checkMotionPage({
        html: dotPage("position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)"),
        baseDir: kitDir()
      });
      const found = result.findings.find((finding) => finding.code === "transform_replaced");
      expect(found?.line).toContain("div#dot has transform: translate(-50%, -50%) in its CSS");
      expect(found?.line).toContain("animates its transform (scale)");
      expect(found?.line).toContain("centre or place a wrapper and animate the inner element");
    }, 120_000);

    it("is quiet when the timeline tweens the only declared component", async () => {
      const result = await checkMotionPage({
        html: dotPage("transform:scale(0.9)"),
        baseDir: kitDir()
      });
      expect(codes(result.findings)).not.toContain("transform_replaced");
    }, 120_000);

    it("names the lost centring translation when only the scale is tweened", async () => {
      const result = await checkMotionPage({
        html: dotPage(
          "position:absolute;left:50%;top:50%;transform:translate(-50%,-50%) scale(1.6)"
        ),
        baseDir: kitDir()
      });
      const found = result.findings.find((finding) => finding.code === "transform_replaced");
      expect(found?.line).toContain("its translation (offset or centring) is lost");
      expect(found?.line).not.toContain("scale is lost");
    }, 120_000);

    it("is quiet for a wrapper that centres while the inner element is tweened, and for a no-op transform", async () => {
      const wrapped = await checkMotionPage({ html: dotPage("", true), baseDir: kitDir() });
      expect(codes(wrapped.findings)).not.toContain("transform_replaced");
      const hinted = await checkMotionPage({
        html: dotPage("transform:translateZ(0)", true),
        baseDir: kitDir()
      });
      expect(codes(hinted.findings)).not.toContain("transform_replaced");
    }, 120_000);
  }
);

describe.skipIf(!chromiumAvailable())("geometry and tiles in stage pixels (Chromium)", () => {
  it("quotes text that leaves the stage in the stage's own pixels", async () => {
    const result = await checkMotionPage({
      html: stagePage(-45),
      viewport: { width: 1280, height: 800 }
    });
    const found = result.findings.find((finding) => finding.code === "text_cut_off");
    expect(found?.line).toContain("h1 runs off the stage");
    // The text box's height and width come from the OS font, so only the layout-determined numbers are
    // pinned: the left edge (200) and a top that sits within a few px of the title's -45 stage px. The same
    // overhang quoted in viewport pixels would be ~30 (the stage is scaled to 2/3), far below the band.
    const quoted = /box x 200–\d+, y −(\d+)–\d+ of a 1920×1080 stage/.exec(found?.line ?? "");
    expect(quoted).not.toBeNull();
    const top = Number(quoted![1]);
    expect(top).toBeGreaterThanOrEqual(40);
    expect(top).toBeLessThanOrEqual(50);
    expect(found?.line).toContain(`the top ${top} px is outside`);
    const inside = await checkMotionPage({ html: stagePage(400) });
    expect(codes(inside.findings)).not.toContain("text_cut_off");
  }, 120_000);

  it("finds a scaled stage without the marker, and still reports its cut-off text", async () => {
    const result = await checkMotionPage({
      html: stagePage(-45, false),
      viewport: { width: 1280, height: 800 }
    });
    const found = result.findings.find((finding) => finding.code === "text_cut_off");
    expect(found?.line).toContain("h1 runs off the stage");
    expect(found?.line).toContain("of a 1920×1080 stage");
  }, 120_000);

  it("measures nothing against a tilted world: no distortion, no cut-off, no stage to crop to", async () => {
    const result = await checkMotionPage({ html: worldPage() });
    expect(codes(result.findings)).not.toContain("stage_distorted");
    expect(codes(result.findings)).not.toContain("text_cut_off");
    const film = await captureArtifactStills(worldPage(), {
      width: 1280,
      height: 800,
      times: [0, 1],
      probeScript: STAGE_BOX_SCRIPT
    });
    expect(parseStageBox(film?.stills[0]?.probe)).toBeNull();
  }, 120_000);

  it("keeps the layout size of a marked, tilted stage out of the distortion check", async () => {
    const marked = worldPage().replace('<div id="world">', '<div id="world" data-mokun-stage>');
    const result = await checkMotionPage({ html: marked });
    expect(codes(result.findings)).not.toContain("stage_distorted");
    expect(codes(result.findings)).not.toContain("text_cut_off");
  }, 120_000);

  it("crops the sheet's tiles to the stage", async () => {
    const film = await captureArtifactStills(stagePage(400), {
      width: 1280,
      height: 800,
      times: [0, 1],
      probeScript: STAGE_BOX_SCRIPT
    });
    if (!film) throw new Error("Chromium unavailable");
    const stage = parseStageBox(film.stills[0]!.probe);
    expect(stage).toMatchObject({ w: expect.closeTo(1280, 0), h: expect.closeTo(720, 0) });
    const { default: sharp } = await import("sharp");
    const frame = { width: 1280, height: 800 };
    const cropped = await sharp((await composeFilmSheet(film.stills, frame, stage))!).metadata();
    const whole = await sharp((await composeFilmSheet(film.stills, frame, null))!).metadata();
    // Two tiles, 560 px wide: 16:9 tiles are 315 px high, the whole 16:10 window 350.
    expect(cropped.height).toBe(14 + 26 + 315 + 14);
    expect(whole.height).toBe(14 + 26 + 350 + 14);
  }, 120_000);

  it("validate_artifact says the tiles show the stage, and its size", async () => {
    const workspace = makeTempDirSync("mokun-stage-sheet-");
    const out = await withFilmEvidence(
      { success: true },
      {
        abs: path.join(workspace, "index.html"),
        html: stagePage(400),
        outputType: "website" as const,
        workspaceRoot: workspace
      },
      [0, 1],
      { visionAvailable: false }
    );
    const json = JSON.parse(out) as { stills: Record<string, unknown> };
    expect(json.stills).toMatchObject({ stage: "1920×1080", tiles: "the stage" });
    const attached = await withFilmEvidence(
      { success: true },
      {
        abs: path.join(workspace, "index.html"),
        html: stagePage(400),
        outputType: "website" as const,
        workspaceRoot: workspace
      },
      [0, 1],
      {
        sessionId: "s1",
        attachImageFromPath: async (sessionId, source) =>
          ({
            id: "img1",
            sessionId,
            originalPath: source,
            tempPath: source,
            mimeType: "image/png",
            width: 1000,
            height: 300,
            byteSize: 1,
            createdAt: 0
          }) as never
      }
    );
    expect(attached).toContain("stage 1920×1080, tiles show the stage");
  }, 120_000);
});
