// Renders index.html frame-by-frame (deterministic window.renderAt) into an MP4.
//   node marketing/promo-video/render.mjs                 → out/mokun-promo.mp4 (1080p30)
//   node marketing/promo-video/render.mjs --fps 60        → smoother, 2× render time
//   node marketing/promo-video/render.mjs --stills 3,15   → out/still-3.png, out/still-15.png
//   node marketing/promo-video/render.mjs --no-audio      → picture only
// The app captures it shows come from capture.mjs (run that first).
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { synthesize } from "./audio.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "out");
mkdirSync(outDir, { recursive: true });

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
if (!existsSync(join(here, "captures", "code-light.png"))) {
  console.error("No app captures yet — run: node marketing/promo-video/capture.mjs");
  process.exit(1);
}
const fps = Number(arg("fps") ?? 30);
const stills = arg("stills")?.split(",").map(Number);
const withAudio = !process.argv.includes("--no-audio");

// GPU raster keeps the big captures cheap to scale; without it a frame takes twice as long.
const browser = await chromium.launch({
  args: [
    ...(process.platform === "darwin" ? ["--use-angle=metal"] : []),
    "--enable-gpu-rasterization",
    "--ignore-gpu-blocklist"
  ]
});
const page = await browser.newPage({
  viewport: { width: 1920, height: 1080 },
  deviceScaleFactor: 1
});
await page.goto(`${pathToFileURL(join(here, "index.html")).href}?render`);
await page.evaluate(async () => {
  await document.fonts.ready;
  await Promise.all([...document.images].map((img) => img.decode()));
});

if (stills) {
  for (const t of stills) {
    await page.evaluate((s) => window.renderAt(s), t);
    writeFileSync(join(outDir, `still-${t}.png`), await page.screenshot({ type: "png" }));
  }
  await browser.close();
  process.exit(0);
}

const duration = await page.evaluate(() => window.PROMO_DURATION);
const scenes = await page.evaluate(() => window.PROMO_SCENES);
const frames = Math.round(duration * fps);
const outFile = join(outDir, "mokun-promo.mp4");
const audioFile = join(outDir, "mokun-promo.wav");
if (withAudio) {
  // The arpeggio enters with the logo, 2.85 s into the cold open.
  writeFileSync(
    audioFile,
    synthesize(
      duration,
      scenes.map((scene) => scene.start),
      2.85
    )
  );
}
const ffmpeg = spawn(
  "ffmpeg",
  [
    ["-y", "-loglevel", "error"],
    ["-f", "image2pipe", "-framerate", String(fps), "-c:v", "mjpeg", "-i", "-"],
    withAudio ? ["-i", audioFile] : [],
    ["-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p"],
    withAudio ? ["-c:a", "aac", "-b:a", "192k", "-shortest"] : [],
    ["-movflags", "+faststart", outFile]
  ].flat(),
  { stdio: ["pipe", "inherit", "inherit"] }
);

const started = Date.now();
for (let f = 0; f < frames; f++) {
  await page.evaluate((s) => window.renderAt(s), f / fps);
  // JPEG at 97 is visually lossless here and encodes ~9× faster than PNG (the grain defeats PNG).
  const frame = await page.screenshot({ type: "jpeg", quality: 97 });
  if (!ffmpeg.stdin.write(frame)) await once(ffmpeg.stdin, "drain");
  if (f % fps === 0)
    process.stdout.write(`\r${Math.round((f / frames) * 100)}%  frame ${f}/${frames}`);
}
ffmpeg.stdin.end();
await once(ffmpeg, "close");
await browser.close();
console.log(`\ndone in ${Math.round((Date.now() - started) / 1000)}s → ${outFile}`);
