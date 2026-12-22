// Renders the Shorts frame by frame into MP4s.
//   node marketing/youtube/render.mjs                      all of them → out/<n>-<id>.mp4 + covers
//   node marketing/youtube/render.mjs local crew           only these
//   … --stills 0,4,8.5      single frames at these beats → out/stills/
//   … --check               text against the safe area, and the loop's seam
//   … --serve               live preview on http://localhost:8092/marketing/youtube/?short=local
//   … --no-audio
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { serveRepo } from "./serve.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "out");
// In posting order: what everybody can use first, what developers look for last.
const ORDER = [
  "design",
  "talk",
  "whiteboard",
  "receipts",
  "build",
  "connect",
  "skills",
  "monday",
  "crew",
  "local",
  "code"
];
const FPS = 60;
// The frame that stands for the Short in a grid: the hook, with everything in it up.
const COVER = {
  design: 13.4,
  talk: 2.1,
  whiteboard: 6.8,
  receipts: 2.6,
  build: 17,
  connect: 4.2,
  skills: 15.6,
  monday: 2.6,
  crew: 3,
  local: 3,
  code: 2
};
const SAFE = { left: 48, top: 288, right: 888, bottom: 1248 };

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const stills = flag("stills") ? args[args.indexOf("--stills") + 1] : null;
const chosen = args.filter((a) => ORDER.includes(a));
const ids = chosen.length > 0 ? chosen : ORDER;

const { root, close } = await serveRepo(flag("serve") ? 8092 : 0);
if (flag("serve")) {
  console.log(`${root}?short=local`);
  await new Promise(() => {});
}

mkdirSync(join(outDir, "stills"), { recursive: true });
const browser = await chromium.launch({
  args: [
    ...(process.platform === "darwin" ? ["--use-angle=metal"] : []),
    "--enable-gpu-rasterization",
    "--ignore-gpu-blocklist"
  ]
});

async function openShort(id) {
  const page = await browser.newPage({
    viewport: { width: 1080, height: 1920 },
    deviceScaleFactor: 1
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));
  await page.goto(`${root}?short=${id}&render`);
  await page.waitForFunction(() => window.renderBeat, null, { timeout: 15000 }).catch(() => {});
  if (errors.length > 0) throw new Error(`${id}: ${errors.join("\n")}`);
  return page;
}

/** Every text block that is up and at rest has to lie inside the safe area. */
async function check(id) {
  const page = await openShort(id);
  const beats = await page.evaluate(() => window.SHORT.beats);
  const worst = new Map();
  let before = new Map();
  for (let b = 0; b < beats; b += 0.25) {
    const boxes = await page.evaluate((beat) => {
      window.renderBeat(beat);
      return [...document.querySelectorAll("[data-safe]")]
        .filter((n) => n.offsetParent !== null && getComputedStyle(n).opacity > 0.5)
        .map((n) => {
          const r = n.getBoundingClientRect();
          return [
            n.dataset.safe,
            Math.round(r.left),
            Math.round(r.top),
            Math.round(r.right),
            Math.round(r.bottom)
          ];
        });
    }, b);
    const now = new Map();
    for (const [name, ...box] of boxes) {
      now.set(name, box);
      const old = before.get(name);
      const seen = box[0] < 1080 && box[1] < 1920 && box[2] > 0 && box[3] > 0;
      const still = seen && old && box.every((v, i) => Math.abs(v - old[i]) < 3);
      const over = Math.max(
        SAFE.left - box[0],
        SAFE.top - box[1],
        box[2] - SAFE.right,
        box[3] - SAFE.bottom
      );
      if (still && over > 0 && over > (worst.get(name)?.over ?? 0))
        worst.set(name, { over, b, box });
    }
    before = now;
  }
  for (const [name, { over, b, box }] of worst)
    console.log(`${id}: "${name}" is ${over} px outside at beat ${b} [${box}]`);
  if (worst.size === 0) console.log(`${id}: all text inside the safe area`);
  await page.close();
}

async function film(id) {
  const page = await openShort(id);
  const { frames, beats, cues } = await page.evaluate(() => window.SHORT);
  const name = `${ORDER.indexOf(id) + 1}-${id}`;
  await page.evaluate((b) => window.renderBeat(b), COVER[id]);
  writeFileSync(join(outDir, `${name}-cover.png`), await page.screenshot());
  const wav = join(outDir, `${name}.wav`);
  const sound = !flag("no-audio");
  if (sound) {
    const { soundtrack } = await import("./audio.mjs");
    soundtrack({ id, seconds: frames / FPS, beats, cues }, wav);
  }
  // H.264 High 4:2:0, BT.709, faststart, 48 kHz AAC: YouTube's upload recommendation.
  const ffmpeg = spawn(
    "ffmpeg",
    [
      "-y",
      "-loglevel",
      "error",
      "-f",
      "image2pipe",
      "-framerate",
      String(FPS),
      "-c:v",
      "mjpeg",
      "-i",
      "-",
      ...(sound ? ["-i", wav] : []),
      "-vf",
      "scale=in_range=full:out_range=tv:out_color_matrix=bt709",
      "-c:v",
      "libx264",
      "-preset",
      "slow",
      "-crf",
      "15",
      "-profile:v",
      "high",
      "-pix_fmt",
      "yuv420p",
      "-color_primaries",
      "bt709",
      "-color_trc",
      "bt709",
      "-colorspace",
      "bt709",
      "-color_range",
      "tv",
      ...(sound ? ["-c:a", "aac", "-b:a", "320k"] : []),
      "-movflags",
      "+faststart",
      join(outDir, `${name}.mp4`)
    ],
    { stdio: ["pipe", "inherit", "inherit"] }
  );
  const started = Date.now();
  for (let f = 0; f < frames; f++) {
    await page.evaluate((b) => window.renderBeat(b), (f / frames) * beats);
    const frame = await page.screenshot({ type: "jpeg", quality: 97 });
    if (!ffmpeg.stdin.write(frame)) await once(ffmpeg.stdin, "drain");
  }
  ffmpeg.stdin.end();
  await once(ffmpeg, "close");
  if (sound) rmSync(wav);
  await page.close();
  console.log(
    `${name}.mp4  ${(frames / FPS).toFixed(1)} s, rendered in ${Math.round((Date.now() - started) / 1000)} s`
  );
}

if (stills) {
  for (const id of ids) {
    const page = await openShort(id);
    for (const b of stills.split(",").map(Number)) {
      await page.evaluate((beat) => window.renderBeat(beat), b);
      writeFileSync(join(outDir, "stills", `${id}-${b}.png`), await page.screenshot());
    }
    await page.close();
  }
} else {
  await Promise.all(ids.map(flag("check") ? check : film));
}
await browser.close();
close();
