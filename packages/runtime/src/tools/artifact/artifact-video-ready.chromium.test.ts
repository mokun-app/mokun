/**
 * A motion page that holds its start on `MokunMotion.ready` (the canvas film engine waits for its
 * fonts and images that way): the export films nothing before the promise has settled.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { captureArtifactFrames } from "./artifact-video-capture.js";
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
});

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../..");
const ANIME_UMD = path.join(
  REPO_ROOT,
  ".cache/design-pack/animejs/2c9cf8ea00329f6768c7d7902252ed977d75ce42/dist/bundles/anime.umd.min.js"
);
const MOTION_KIT = path.join(REPO_ROOT, "packages/runtime/design-pack/parts/motion-kit.js");

/**
 * A canvas film whose draw reads a flag that only an image decode sets (time-free, like the fonts
 * and images of a real film; the page's own timers are virtual while it is filmed): a frame
 * filmed before the decode finished would be white, one filmed after it is black.
 */
const READY_PAGE = `<!doctype html><style>body{margin:0}canvas{display:block}</style>
<canvas id="c" width="64" height="40"></canvas>
<script src="vendor/anime.umd.min.js"></script><script src="vendor/motion-kit.js"></script>
<script>
const g = document.getElementById("c").getContext("2d");
let loaded = false;
const tl = anime.createTimeline({ autoplay: false });
MokunMotion.clock(tl, () => { g.fillStyle = loaded ? "#000" : "#fff"; g.fillRect(0, 0, 64, 40); }, 1);
const image = new Image();
image.src = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
MokunMotion.ready(image.decode().then(() => { loaded = true; }));
MokunMotion.register(tl);
</script>`;

describe.skipIf(!chromiumAvailable() || !existsSync(ANIME_UMD))(
  "video export of a page that holds its start on MokunMotion.ready (Chromium)",
  () => {
    it("films the frames after the readiness promise has settled", async () => {
      const baseDir = makeTempDirSync("mokun-video-ready-");
      mkdirSync(path.join(baseDir, "vendor"));
      writeFileSync(path.join(baseDir, "vendor/anime.umd.min.js"), readFileSync(ANIME_UMD));
      writeFileSync(path.join(baseDir, "vendor/motion-kit.js"), readFileSync(MOTION_KIT));
      const capture = await captureArtifactFrames(READY_PAGE, {
        width: 64,
        height: 40,
        fps: 4,
        baseDir,
        outDir: makeTempDirSync("mokun-video-ready-frames-")
      });
      if (!capture) throw new Error("Chromium unavailable");
      expect(capture.frames).toHaveLength(4);
      const { default: sharp } = await import("sharp");
      for (const file of capture.frames) {
        const { data } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
        expect(data[0]).toBe(0);
      }
    }, 120_000);
  }
);
