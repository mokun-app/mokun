// Renders index.html frame by frame (deterministic window.renderAt) into MP4s.
//   node marketing/promo-video/render.mjs                    → both cuts (below)
//   node marketing/promo-video/render.mjs --cut main         → out/mokun-promo.mp4        (16:9, 1080p)
//   node marketing/promo-video/render.mjs --cut short        → out/mokun-promo-short.mp4  (9:16, 1080×1920)
//   … --format wide|tall     override the cut's format       … --fps 60    smoother, 2× render time
//   … --no-audio             picture only                    … --stills 3,15  PNG frames (output time)
// The app captures come from capture.mjs (run that first). Frames are piped straight into
// ffmpeg, so no frame folder is left behind.
import { chromium } from "playwright";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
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
if (!existsSync(join(here, "captures", "marks.js"))) {
  console.error("No app captures yet — run: node marketing/promo-video/capture.mjs");
  process.exit(1);
}
const CUTS = {
  main: { format: "wide", file: "mokun-promo" },
  short: { format: "tall", file: "mokun-promo-short" }
};
const cuts = arg("cut") ? [arg("cut")] : Object.keys(CUTS);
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

/** Two-pass EBU R128 loudnorm to −14 LUFS integrated, −2 dBTP (AAC adds up to a decibel): the level social and YouTube play at. */
function normalize(wav, target) {
  const filter = "loudnorm=I=-14:TP=-2:LRA=11";
  const probe = spawnSync(
    "ffmpeg",
    ["-hide_banner", "-i", wav, "-af", `${filter}:print_format=json`, "-f", "null", "-"],
    { encoding: "utf8" }
  );
  const json = probe.stderr.slice(probe.stderr.lastIndexOf("{"));
  const m = JSON.parse(json.slice(0, json.indexOf("}") + 1));
  const second = `${filter}:linear=true:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}`;
  spawnSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-i",
    wav,
    "-af",
    second,
    "-ar",
    "48000",
    target
  ]);
}

async function renderCut(cut) {
  const { format: cutFormat, file } = CUTS[cut];
  const format = arg("format") ?? cutFormat;
  const size = format === "tall" ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(
    `${pathToFileURL(join(here, "index.html")).href}?render&cut=${cut}&format=${format}`
  );
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((img) => img.decode()));
  });
  if (errors.length > 0) throw new Error(errors.join("\n"));

  if (stills) {
    for (const t of stills) {
      await page.evaluate((s) => window.renderAt(s), t);
      writeFileSync(join(outDir, `still-${cut}-${t}.png`), await page.screenshot({ type: "png" }));
    }
    await page.close();
    return;
  }

  const duration = await page.evaluate(() => window.PROMO_DURATION);
  const cues = await page.evaluate(() => window.PROMO_CUES);
  const frames = Math.round(duration * fps);
  const outFile = join(outDir, `${file}.mp4`);
  const rawWav = join(outDir, `${file}.raw.wav`);
  const wav = join(outDir, `${file}.wav`);
  if (withAudio) {
    writeFileSync(rawWav, synthesize(duration, cues));
    normalize(rawWav, wav);
    rmSync(rawWav);
  }
  // H.264 High, yuv420p, BT.709 tags, faststart: what X, LinkedIn, Reddit and YouTube take as is.
  const ffmpeg = spawn(
    "ffmpeg",
    [
      ["-y", "-loglevel", "error"],
      ["-f", "image2pipe", "-framerate", String(fps), "-c:v", "mjpeg", "-i", "-"],
      withAudio ? ["-i", wav] : [],
      [
        "-c:v",
        "libx264",
        "-preset",
        "slow",
        "-crf",
        "17",
        "-profile:v",
        "high",
        "-pix_fmt",
        "yuv420p"
      ],
      ["-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709"],
      withAudio ? ["-c:a", "aac", "-b:a", "256k", "-shortest"] : [],
      ["-movflags", "+faststart", outFile]
    ].flat(),
    { stdio: ["pipe", "inherit", "inherit"] }
  );

  const started = Date.now();
  for (let f = 0; f < frames; f++) {
    await page.evaluate((s) => window.renderAt(s), f / fps);
    // JPEG at 95 is visually lossless here and encodes far faster than PNG.
    const frame = await page.screenshot({ type: "jpeg", quality: 95 });
    if (!ffmpeg.stdin.write(frame)) await once(ffmpeg.stdin, "drain");
    if (f % fps === 0)
      process.stdout.write(`\r${cut}: ${Math.round((f / frames) * 100)}%  frame ${f}/${frames}`);
  }
  ffmpeg.stdin.end();
  await once(ffmpeg, "close");
  if (withAudio) rmSync(wav);
  // A poster frame for players and the website: the end card, fully printed.
  await page.evaluate((s) => window.renderAt(s), duration - 1);
  writeFileSync(join(outDir, `${file}-poster.png`), await page.screenshot({ type: "png" }));
  await page.close();
  console.log(`\n${cut}: ${Math.round((Date.now() - started) / 1000)}s → ${outFile}`);
}

for (const cut of cuts) {
  if (!CUTS[cut]) throw new Error(`unknown --cut ${cut} (main, short)`);
  await renderCut(cut);
}
await browser.close();
