/**
 * The film check on scene cuts: a cut written with `visibility` plays forward but is not undone by
 * seeking back, a cut written with opacity is.
 */

import { existsSync } from "node:fs";
import { createRequire } from "node:module";

import { afterAll, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { checkMotionPage } from "./artifact-motion-check.js";
import { disposeAllWarmBrowsers } from "../browser-verify/warm-session.js";
import { ANIME_UMD, writeMotionVendor } from "./motion-page-test-support.js";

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

function kitDir(): string {
  const dir = makeTempDirSync("mokun-scrub-kit-");
  writeMotionVendor(dir);
  return dir;
}

/** Two scenes of 2 s each; `cut` is the timeline code that switches from the first to the second at 2 s. */
function twoScenes(initial: string, cut: string): string {
  return `<!doctype html><style>body{margin:0;background:#101018}
.scene{position:absolute;left:20px;top:20px;width:200px;height:100px;background:#fff;${initial}}
#b{background:#c33;top:140px}</style>
<div class="scene" id="a"></div><div class="scene" id="b"></div>
<script src="vendor/anime.umd.min.js"></script><script src="vendor/motion-kit.js"></script>
<script>
const tl = anime.createTimeline({ autoplay: false });
tl.add("#a", { x: [0, 40], duration: 2000, ease: "linear" }, 0);
tl.add("#b", { x: [0, 40], duration: 2000, ease: "linear" }, 2000);
${cut}
MokunMotion.register(tl);
</script>`;
}

const VISIBILITY_CUT = `tl.set("#a", { opacity: 0, visibility: "hidden" }, 2000);
tl.set("#b", { opacity: 1, visibility: "visible" }, 2000);`;
const OPACITY_CUT = `tl.set("#a", { opacity: 0 }, 2000);
tl.set("#b", { opacity: 1 }, 2000);`;

describe.skipIf(!chromiumAvailable() || !existsSync(ANIME_UMD))(
  "scrubbing back through a film (Chromium)",
  () => {
    it("reports a cut by visibility that seeking back does not undo", async () => {
      const result = await checkMotionPage({
        html: twoScenes("", VISIBILITY_CUT).replace("#b{", "#b{opacity:0;visibility:hidden;"),
        baseDir: kitDir()
      });
      const found = result.findings.find((finding) => finding.code === "scrub_mismatch");
      expect(found?.line).toContain("scrubbing back to");
      expect(found?.line).toContain("visibility");
    }, 120_000);

    it("is quiet for an entrance tween inside a scene that is cut away by opacity", async () => {
      const html = twoScenes("", OPACITY_CUT)
        .replace("#b{", "#b{opacity:0;")
        .replace(
          '<div class="scene" id="b"></div>',
          '<div class="scene" id="b"><i id="chip">x</i></div>'
        )
        .replace(
          "MokunMotion.register",
          'tl.add("#chip", { opacity: [0, 1], duration: 100 }, 100);\nMokunMotion.register'
        );
      const result = await checkMotionPage({ html, baseDir: kitDir() });
      expect(result.findings.map((finding) => finding.code)).not.toContain("scrub_mismatch");
    }, 120_000);

    it("is quiet for a cut by opacity", async () => {
      const result = await checkMotionPage({
        html: twoScenes("", OPACITY_CUT).replace("#b{", "#b{opacity:0;"),
        baseDir: kitDir()
      });
      expect(result.findings.map((finding) => finding.code)).not.toContain("scrub_mismatch");
    }, 120_000);
  }
);
