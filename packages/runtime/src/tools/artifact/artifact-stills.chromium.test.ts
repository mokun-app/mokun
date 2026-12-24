/**
 * Stills of a moving page on the real Chromium: the picture at an asked time is the film's picture at
 * that time (CSS animation on the virtual clock, timeline by exact seek), the contact sheet is one
 * image, and the motion check names what is wrong with a deliberately bad film and nothing for a good
 * one.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { composeFilmSheet } from "./artifact-film-sheet.js";
import { checkMotionPage } from "./artifact-motion-check.js";
import { captureArtifactStills } from "./artifact-stills.js";
import { withFilmEvidence } from "../definitions/handlers/artifact-film-handlers.js";
import { disposeAllWarmBrowsers } from "../browser-verify/warm-session.js";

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

/** A 20 px black box slides 300 px in two seconds (CSS animation, no script). */
const CSS_PAGE = `<!doctype html><html data-duration="2"><style>body{margin:0;background:#fff}
#box{position:absolute;top:80px;left:0;width:20px;height:40px;background:#000;
animation:go 2s linear forwards}@keyframes go{to{transform:translateX(300px)}}</style><div id="box"></div>`;

const KIT_PAGE = `<!doctype html><style>body{margin:0;background:#fff}
#box{position:absolute;top:80px;left:0;width:20px;height:40px;background:#000}</style>
<div id="box"></div>
<script src="vendor/anime.umd.min.js"></script><script src="vendor/motion-kit.js"></script>
<script>
const tl = anime.createTimeline({ autoplay: false });
tl.add("#box", { x: [0, 300], duration: 2000, ease: "linear" }, 0);
MokunMotion.register(tl);
</script>`;

/** Opening empty, two lines of text on top of each other, a bar moved by `left`, a random in the source. */
const BAD_FILM = `<!doctype html><html data-duration="3"><style>
body{margin:0;background:#101018;color:#fff;font:700 40px sans-serif}
h1,p{position:absolute;left:40px;margin:0;font-size:40px;opacity:0;animation:in .3s .6s forwards}
h1{top:100px}p{top:120px}
.bar{position:absolute;top:10px;left:0;width:10px;height:10px;background:#fff;animation:slide 3s linear forwards}
@keyframes in{to{opacity:1}}@keyframes slide{to{left:200px}}</style>
<h1>Harbour lights</h1><p>Night ferry timetable</p><div class="bar"></div>
<script>const seed = Math.random();</script>`;

/** The same film done right: a visible opening, separated text, transform motion all the way. */
const GOOD_FILM = `<!doctype html><html data-duration="2"><style>
body{margin:0;background:#101018;color:#fff;font:700 40px sans-serif}
h1,p{position:absolute;left:40px;margin:0;font-size:40px}h1{top:100px}p{top:220px}
.bar{position:absolute;top:10px;left:0;width:10px;height:10px;background:#fff;animation:slide 2s linear forwards}
@keyframes slide{to{transform:translateX(200px)}}</style>
<h1>Harbour lights</h1><p>Night ferry timetable</p><div class="bar"></div>`;

function kitDir(): string {
  const dir = makeTempDirSync("mokun-stills-kit-");
  mkdirSync(path.join(dir, "vendor"));
  writeFileSync(path.join(dir, "vendor/anime.umd.min.js"), readFileSync(ANIME_UMD));
  writeFileSync(path.join(dir, "vendor/motion-kit.js"), readFileSync(MOTION_KIT));
  return dir;
}

/** x of the first dark pixel on row 100 of a PNG. */
async function boxLeft(png: Buffer): Promise<number> {
  const { default: sharp } = await import("sharp");
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  for (let x = 0; x < info.width; x += 1) {
    if ((data[(100 * info.width + x) * info.channels] ?? 255) < 128) return x;
  }
  return -1;
}

describe.skipIf(!chromiumAvailable())("stills of a moving page (Chromium)", () => {
  it("shoots a CSS animation at the asked times, clamped and in order", async () => {
    const film = await captureArtifactStills(CSS_PAGE, {
      width: 360,
      height: 200,
      times: [2, 0.5, 1, 99, -3]
    });
    if (!film) throw new Error("Chromium unavailable");
    expect(film.seconds).toBe(2);
    expect(film.hasTimeline).toBe(false);
    expect(film.stills.map((still) => still.at)).toEqual([0, 0.5, 1, 2]);
    const lefts = await Promise.all(film.stills.map((still) => boxLeft(still.png)));
    expect(lefts[0]).toBe(0);
    expect(lefts[1]).toBeCloseTo(75, -1);
    expect(lefts[2]).toBeCloseTo(150, -1);
    expect(lefts[3]).toBeGreaterThanOrEqual(298);
  }, 60_000);

  it.skipIf(!existsSync(ANIME_UMD))(
    "seeks a registered timeline to the exact time",
    async () => {
      const film = await captureArtifactStills(KIT_PAGE, {
        width: 360,
        height: 200,
        times: [1.2, 0.3, 1.9],
        baseDir: kitDir()
      });
      if (!film) throw new Error("Chromium unavailable");
      expect(film.hasTimeline).toBe(true);
      expect(film.stills.map((still) => still.at)).toEqual([0.3, 1.2, 1.9]);
      expect(await boxLeft(film.stills[1]!.png)).toBeCloseTo(180, 0);
      expect(await boxLeft(film.stills[0]!.png)).toBeCloseTo(45, 0);
    },
    60_000
  );

  it("tiles the stills into one labelled sheet", async () => {
    const film = await captureArtifactStills(CSS_PAGE, {
      width: 360,
      height: 200,
      times: [0, 0.5, 1, 1.5, 2]
    });
    if (!film) throw new Error("Chromium unavailable");
    const sheet = await composeFilmSheet(film.stills, { width: 360, height: 200 });
    const { default: sharp } = await import("sharp");
    const info = await sharp(sheet!).metadata();
    expect(info.format).toBe("png");
    expect(info.width).toBe(3 * 440 + 4 * 14);
    expect(info.height).toBeGreaterThan(2 * 200);
  }, 60_000);

  it("names what is wrong with a bad film, and nothing for a good one", async () => {
    const bad = await checkMotionPage({ html: BAD_FILM });
    expect(bad.sampled).toBe(true);
    const codes = bad.findings.map((finding) => finding.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        "blank_first_frame",
        "text_overlap",
        "layout_animated",
        "random_source"
      ])
    );
    expect(bad.findings.find((finding) => finding.code === "text_overlap")?.line).toContain(
      "h1 and p"
    );
    const good = await checkMotionPage({ html: GOOD_FILM });
    expect(good.findings).toEqual([]);
  }, 120_000);
  it("validate_artifact: the film check and one contact sheet, kept in the workspace and attached", async () => {
    const workspace = makeTempDirSync("mokun-film-evidence-");
    mkdirSync(path.join(workspace, "artifacts"));
    const attached: string[] = [];
    const page = {
      abs: path.join(workspace, "artifacts", "index.html"),
      html: BAD_FILM,
      outputType: "animation" as const,
      workspaceRoot: workspace
    };
    const out = await withFilmEvidence(
      { success: true, valid: true, needsFixes: false },
      page,
      [0, 1, 2.5],
      {
        sessionId: "s1",
        attachImageFromPath: async (sessionId, source) => {
          attached.push(source);
          return {
            id: "img1",
            sessionId,
            originalPath: source,
            tempPath: source,
            mimeType: "image/png",
            width: 1000,
            height: 300,
            byteSize: 1,
            createdAt: 0
          } as never;
        }
      }
    );
    expect(attached).toHaveLength(1);
    const sheet = attached[0]!;
    expect(path.relative(workspace, sheet)).toMatch(
      /^\.mokun[\\/]verify-screenshots[\\/]verify-\d+\.png$/
    );
    expect(existsSync(sheet)).toBe(true);
    const json = JSON.parse(out.slice(0, out.indexOf("\n")));
    expect(json.valid).toBe(true);
    expect(json.film_check.map((entry: { code: string }) => entry.code)).toContain("text_overlap");
    expect(json.stills).toEqual({ at_seconds: [0, 1, 2.5], film_seconds: 3 });
    expect(out).toContain("MOKUN_TOOL_VISION");
    expect(out).toContain(`[Film contact sheet attached for vision: ${sheet}]`);
    expect(out).toContain("already in your context");
    expect(out).not.toContain("mokun-film-sheet");
  }, 120_000);

  it("validate_artifact without vision hands over a workspace-relative sheet path", async () => {
    const workspace = makeTempDirSync("mokun-film-novision-");
    const out = await withFilmEvidence(
      { success: true },
      {
        abs: path.join(workspace, "index.html"),
        html: GOOD_FILM,
        outputType: "animation" as const,
        workspaceRoot: workspace
      },
      [0, 1],
      { visionAvailable: false }
    );
    const json = JSON.parse(out) as { sheet_path: string };
    expect(path.isAbsolute(json.sheet_path)).toBe(false);
    expect(existsSync(path.join(workspace, json.sheet_path))).toBe(true);
  }, 120_000);
});

/** A 1920x1080 stage scaled to the 1280-wide viewport; `flex` is what the body's flex row does to it. */
function stagePage(opts: { marked: boolean; flex: string; left: number; top: number }): string {
  return `<!doctype html><html data-duration="2"><style>
html,body{margin:0;height:100%;background:#000}
body{display:flex;align-items:center;justify-content:center;overflow:hidden}
#stage{position:relative;width:1920px;height:1080px;${opts.flex};background:#123;transform:scale(0.666667)}
h1{position:absolute;left:${opts.left}px;top:${opts.top}px;margin:0;font:700 60px sans-serif;color:#fff;white-space:nowrap}
</style><div id="stage"${opts.marked ? " data-mokun-stage" : ""}><h1>Harbour lights tonight</h1></div>`;
}

describe.skipIf(!chromiumAvailable())("text against the stage (Chromium)", () => {
  const codes = (found: { code: string }[]): string[] => found.map((finding) => finding.code);

  it("names text that runs off a marked stage and the stage a flex row shrank", async () => {
    const shrunk = await checkMotionPage({
      html: stagePage({ marked: true, flex: "flex:0 1 auto", left: 800, top: 400 }),
      viewport: { width: 1280, height: 800 }
    });
    expect(codes(shrunk.findings)).toEqual(
      expect.arrayContaining(["stage_distorted", "text_cut_off"])
    );
    expect(shrunk.findings.find((f) => f.code === "stage_distorted")?.line).toContain(
      "declared 1920×1080"
    );
    expect(shrunk.findings.find((f) => f.code === "text_cut_off")?.line).toContain(
      "runs off the stage"
    );
  }, 120_000);

  it("finds an unmarked stage by its fixed size and fill, and is quiet for a well-set stage", async () => {
    const unmarked = await checkMotionPage({
      html: stagePage({ marked: false, flex: "flex:none", left: 100, top: 1060 }),
      viewport: { width: 1280, height: 800 }
    });
    expect(codes(unmarked.findings)).toContain("text_cut_off");
    expect(codes(unmarked.findings)).not.toContain("stage_distorted");
    const good = await checkMotionPage({
      html: stagePage({ marked: true, flex: "flex:none", left: 200, top: 400 }),
      viewport: { width: 1280, height: 800 }
    });
    expect(
      codes(good.findings).filter((code) => code.startsWith("stage_") || code === "text_cut_off")
    ).toEqual([]);
  }, 120_000);
});
