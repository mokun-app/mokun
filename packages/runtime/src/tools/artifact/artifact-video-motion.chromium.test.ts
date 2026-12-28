/**
 * A page built with the motion kit (Anime.js timeline + `MokunMotion.register`) exported to
 * frames: the timeline sets the length, and every frame is seeked to its own time.
 */

import { existsSync } from "node:fs";
import { createRequire } from "node:module";

import { afterAll, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { captureArtifactFrames } from "./artifact-video-capture.js";
import { withArtifactPage } from "../browser-verify/render-export.js";
import { disposeAllWarmBrowsers } from "../browser-verify/warm-session.js";
import { ANIME_UMD, writeMotionVendor } from "./motion-page-test-support.js";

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
});

/** A 20 px box that moves 300 px in two seconds on a paused Anime.js timeline the kit registers. */
const KIT_PAGE = `<!doctype html><style>body{margin:0;background:#fff}
#box{position:absolute;top:80px;left:0;width:20px;height:40px;background:#000}</style>
<div id="box"></div>
<script src="vendor/anime.umd.min.js"></script><script src="vendor/motion-kit.js"></script>
<script>
const tl = anime.createTimeline({ autoplay: false });
tl.label("scene:move", 0).add("#box", { x: [0, 300], duration: 2000, ease: "linear" }, 0);
MokunMotion.register(tl);
</script>`;

function kitPageDir(): string {
  const dir = makeTempDirSync("mokun-video-kit-");
  writeMotionVendor(dir);
  return dir;
}

describe.skipIf(!chromiumAvailable() || !existsSync(ANIME_UMD))(
  "video export of a motion kit page (Chromium)",
  () => {
    it("takes the length from the timeline and films every frame at its own time", async () => {
      const baseDir = kitPageDir();
      const capture = await captureArtifactFrames(KIT_PAGE, {
        width: 320,
        height: 200,
        fps: 10,
        baseDir,
        outDir: makeTempDirSync("mokun-video-kit-frames-")
      });
      if (!capture) throw new Error("Chromium unavailable");
      expect(capture.source).toBe("declared");
      expect(capture.frames).toHaveLength(20);
      const { default: sharp } = await import("sharp");
      const lefts: number[] = [];
      for (const file of capture.frames) {
        const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
        let left = -1;
        for (let x = 0; x < info.width && left < 0; x += 1) {
          if ((data[(100 * info.width + x) * info.channels] ?? 255) < 128) left = x;
        }
        lefts.push(left);
      }
      // Frame i is at t = i / 10 s, the box at 150 px per second.
      expect(lefts).toEqual(Array.from({ length: 20 }, (_, i) => i * 15));
    }, 120_000);

    it("lands on the same picture whichever way a time is reached", async () => {
      const baseDir = kitPageDir();
      const positions = await withArtifactPage(
        KIT_PAGE,
        { width: 320, height: 200, scale: 1, secureOrigin: true, baseDir },
        async (page, load) => {
          await load();
          const at = async (seconds: number): Promise<number> =>
            (await page.evaluate(
              `(() => { window.__mokunMotion.seek(${seconds}); return document.querySelector("#box").getBoundingClientRect().left; })()`
            )) as number;
          const direct = await at(1.2);
          await at(0.3);
          await at(1.9);
          const jumped = await at(1.2);
          const sound = (await page.evaluate(
            "JSON.stringify([window.__mokunMotion.duration, window.__mokunMotion.scenes()])"
          )) as string;
          return { direct, jumped, sound };
        }
      );
      expect(positions?.jumped).toBe(positions?.direct);
      expect(positions?.direct).toBeCloseTo(180, 0);
      expect(JSON.parse(positions?.sound ?? "[]")).toEqual([2, [{ id: "move", at: 0 }]]);
    }, 60_000);

    it("hands a drawn scene the exact time of a 60 fps frame", async () => {
      const page = KIT_PAGE.replace(
        "MokunMotion.register",
        "MokunMotion.clock(tl, (t) => { window.drawnAt = t; }, 2);\nMokunMotion.register"
      );
      const drawn = await withArtifactPage(
        page,
        { width: 320, height: 200, scale: 1, secureOrigin: true, baseDir: kitPageDir() },
        async (tab, load) => {
          await load();
          return (await tab.evaluate(
            `[...Array(120).keys(), 7, 0].map((i) => { window.__mokunMotion.seek(i / 60); return window.drawnAt; })`
          )) as number[];
        }
      );
      const asked = [...Array(120).keys(), 7, 0].map((i) => i / 60);
      const off = asked.map((seconds, i) => Math.abs((drawn?.[i] ?? Number.NaN) - seconds));
      expect(Math.max(...off)).toBeLessThan(1e-5);
    }, 60_000);
  }
);
