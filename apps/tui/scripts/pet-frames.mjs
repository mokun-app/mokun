// Renders the desktop pet's poses into looping PNGs for the terminal client.
// Run after the pet's art or stylesheet changes: node apps/tui/scripts/pet-frames.mjs
import { build } from "esbuild";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

import { encodeApng } from "./png.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const bundle = join(here, "../dist/pet-poses.mjs");
const SIZE = 192; // px of one frame, sharp on a 2x screen at about 14 cells
const FRAME_MS = 80; // 12.5 frames a second
const LOOP_MS = { idle: 4160, sleeping: 4000, celebrating: 2400 };
const DEFAULT_LOOP_MS = 2240;

await build({
  entryPoints: [join(here, "pet-poses.tsx")],
  outfile: bundle,
  bundle: true,
  platform: "node",
  format: "esm",
  jsx: "automatic",
  loader: { ".css": "empty" },
  banner: { js: 'import{createRequire}from"module";const require=createRequire(import.meta.url);' },
  logLevel: "warning"
});
Object.defineProperty(globalThis, "localStorage", { value: undefined, configurable: true });
const { poses } = await import(pathToFileURL(bundle).href);
const css = readFileSync(join(here, "../../tauri-gui/src/features/chat/companion-pet.css"), "utf8");

const browser = await chromium.launch(
  process.env.HEADLESS_SHELL ? { executablePath: process.env.HEADLESS_SHELL } : {}
);
const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE } });
for (const { pose, markup } of poses) {
  // The box is 64 units wide; the margin around it holds bubbles, hops and hearts.
  await page.setContent(`<style>${css}
    html,body{margin:0;background:transparent}
    .cx-pet{position:static!important;width:${SIZE}px;height:${SIZE}px;padding:0;border:0;background:none;box-shadow:none}
    .cx-pet svg{width:80%;height:80%;margin:14% 10% 6%;overflow:visible}
  </style>${markup}`);
  const loop = LOOP_MS[pose] ?? DEFAULT_LOOP_MS;
  const frames = [];
  for (let at = 0; at < loop; at += FRAME_MS) {
    await page.evaluate(
      ({ at, loop }) => {
        for (const animation of document.getAnimations()) {
          // Stretch each animation to a whole number of cycles so the loop has no jump.
          const timing = animation.effect.getTiming();
          animation.pause();
          if (timing.iterations !== Infinity) {
            if (animation.animationName !== "cx-pet-arrive") animation.currentTime = at;
            else animation.finish();
            continue;
          }
          const cycle = timing.duration * (timing.direction === "alternate" ? 2 : 1);
          const cycles = Math.max(1, Math.round(loop / cycle));
          animation.currentTime = (at / loop) * cycles * cycle;
        }
      },
      { at, loop }
    );
    const png = await page.screenshot({ omitBackground: true });
    const rgba = await page.evaluate(async (base64) => {
      const image = await createImageBitmap(
        await (await fetch(`data:image/png;base64,${base64}`)).blob()
      );
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0);
      const data = context.getImageData(0, 0, image.width, image.height).data;
      let binary = "";
      for (let i = 0; i < data.length; i += 0x8000)
        binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
      return btoa(binary);
    }, png.toString("base64"));
    frames.push(Buffer.from(rgba, "base64"));
  }
  const file = encodeApng(frames, SIZE, FRAME_MS);
  writeFileSync(join(here, `../assets/pet/${pose}.png`), file);
  console.log(`${pose}: ${frames.length} frames, ${Math.round(file.length / 1024)} KB`);
}
await browser.close();
rmSync(bundle);
