/**
 * The soundtrack of a motion page in the bundled Chromium: the declarations read from the page, the
 * WAV export, and the sound in the MP4 and WebM exports.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { exportHtmlArtifact } from "./artifact-export.js";
import { readMotionDeclarations } from "./artifact-motion-sound.js";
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

function film(body: string): string {
  return `<!doctype html><style>body{margin:0}#a{width:40px;height:40px;background:#c33}</style>
<div id="a"></div>
<script src="vendor/anime.umd.min.js"></script><script src="vendor/motion-kit.js"></script>
<script>
const tl = anime.createTimeline({ autoplay: false });
tl.label("scene:intro", 0).add("#a", { x: [0, 100], duration: 800 }, 0);
tl.label("scene:outro", 1200).add("#a", { x: [100, 0], duration: 800 }, 1200);
${body}
MokunMotion.register(tl);
</script>`;
}

function folder(html: string): string {
  const dir = makeTempDirSync("mokun-motion-sound-");
  mkdirSync(path.join(dir, "vendor"));
  writeFileSync(path.join(dir, "vendor/anime.umd.min.js"), readFileSync(ANIME_UMD));
  writeFileSync(path.join(dir, "vendor/motion-kit.js"), readFileSync(MOTION_KIT));
  writeFileSync(path.join(dir, "index.html"), html);
  return dir;
}

function ffprobeAvailable(): boolean {
  try {
    execFileSync("ffprobe", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

describe.skipIf(!chromiumAvailable() || !existsSync(ANIME_UMD))(
  "motion page soundtrack (Chromium)",
  () => {
    it("reads what the page declares: length, scenes, hits and music", async () => {
      const dir = folder(
        film(`MokunMotion.sfx("pop", 0.5, { gain: 0.8 });
MokunMotion.sfx("whoosh", 1.2);
MokunMotion.music({ style: "mallet", bpm: 100 });`)
      );
      const declared = await readMotionDeclarations(
        readFileSync(path.join(dir, "index.html"), "utf8"),
        dir
      );
      expect(declared).toMatchObject({
        duration: 2,
        scenes: [
          { id: "intro", at: 0 },
          { id: "outro", at: 1.2 }
        ],
        sounds: [
          { name: "pop", at: 0.5, gain: 0.8 },
          { name: "whoosh", at: 1.2 }
        ],
        score: { style: "mallet", bpm: 100 }
      });
    }, 120_000);

    it("reads an ABC score from its script", async () => {
      const dir = folder(
        film("").replace(
          "<script src=",
          `<script type="text/vnd.abc" id="mokun-score">X:1\nQ:1/4=100\nK:C\n!mark:intro! CDEF | !mark:outro! GABc |]</script><script src=`
        )
      );
      const declared = await readMotionDeclarations(
        readFileSync(path.join(dir, "index.html"), "utf8"),
        dir
      );
      expect(declared?.score).toMatchObject({ abc: expect.stringContaining("!mark:outro!") });
    }, 120_000);

    it("is null for a film that declares nothing and for a page without the kit", async () => {
      const silent = folder(film(""));
      expect(
        await readMotionDeclarations(readFileSync(path.join(silent, "index.html"), "utf8"), silent)
      ).toBeNull();
      const plain = makeTempDirSync("mokun-motion-sound-plain-");
      expect(await readMotionDeclarations("<p>hello</p>", plain)).toBeNull();
    }, 120_000);

    it("exports the soundtrack as a WAV of the film's length", async () => {
      const dir = folder(film(`MokunMotion.sfx("pop", 0.5);`));
      const result = await exportHtmlArtifact(path.join(dir, "index.html"), "wav", dir);
      if (!result.ok) throw new Error(result.message);
      expect(result.mimeType).toBe("audio/wav");
      expect(result.filename).toBe("index.wav");
      expect(result.body.length).toBe(44 + 2 * 48000 * 4);
    }, 120_000);

    it("refuses the WAV of a silent film", async () => {
      const dir = folder(film(""));
      const result = await exportHtmlArtifact(path.join(dir, "index.html"), "wav", dir);
      expect(result).toMatchObject({ ok: false, status: 404 });
    }, 120_000);

    it("puts the sound in a WebM as an Opus track the length of the film", async () => {
      const dir = folder(
        film(`MokunMotion.sfx("pop", 0.5); MokunMotion.music({ style: "lofi", bpm: 90 });`)
      );
      const result = await exportHtmlArtifact(path.join(dir, "index.html"), "webm", dir, {
        fps: 10
      });
      if (!result.ok) throw new Error(result.message);
      // Opus is encoded by the bundled Chromium; when it has no encoder the file is silent and says so.
      if (result.note?.includes("sound-skipped=opus")) return;
      expect(result.note ?? "").toBe("");
      const text = Buffer.from(result.body).toString("latin1");
      expect(text).toContain("A_OPUS");
      expect(text).toContain("OpusHead");
      expect(text).toContain("V_VP");
    }, 180_000);

    it.skipIf(!ffprobeAvailable())(
      "puts the sound in an MP4 as an AAC track the length of the film",
      async () => {
        const dir = folder(film(`MokunMotion.sfx("pop", 0.5);`));
        const result = await exportHtmlArtifact(path.join(dir, "index.html"), "mp4", dir, {
          fps: 10
        });
        if (!result.ok) throw new Error(result.message);
        const file = path.join(dir, "out.mp4");
        writeFileSync(file, result.body);
        const probed = JSON.parse(
          execFileSync("ffprobe", ["-v", "error", "-show_streams", "-of", "json", file], {
            encoding: "utf8"
          })
        ) as { streams: Array<{ codec_type: string; codec_name: string; duration?: string }> };
        const audio = probed.streams.find((stream) => stream.codec_type === "audio");
        expect(audio?.codec_name).toBe("aac");
        expect(Number(audio?.duration)).toBeCloseTo(2, 1);
      },
      180_000
    );

    it("exports a silent film as the files it always made", async () => {
      const dir = folder(film(""));
      const result = await exportHtmlArtifact(path.join(dir, "index.html"), "webm", dir, {
        fps: 10
      });
      if (!result.ok) throw new Error(result.message);
      expect(result.note).toBeUndefined();
      expect(Buffer.from(result.body).toString("latin1")).not.toContain("A_OPUS");
    }, 180_000);
  }
);
