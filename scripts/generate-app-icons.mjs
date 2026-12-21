#!/usr/bin/env node
// Renders every app icon from the one drawing, marketing/mokun_website/assets/img/hand/app-icon.svg
// (the Riso cup on its apricot tile), with Playwright's Chromium:
//   - macOS: the AppIcon set at each size, drawn at that size, rounded tile with alpha
//   - iPhone: one opaque full-bleed 1024 square (iOS masks the corners; the App Store rejects alpha)
//   - Android: the adaptive icon layers, monochrome layer and notification icon as vector drawables
//   - Windows / Linux: the Tauri icon set through `tauri icon`, from a 1024 render
//   - browser extension: 16–128 px
// Tray and menu-bar icons and the in-app figures are separate drawings and stay as they are.
//
//   node scripts/generate-app-icons.mjs
//
// `MOKUN_CHROMIUM` points at a Chromium binary when Playwright's own is absent.

import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeAndroidIcons } from "./lib/android-icon-vector.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const at = (relative) => path.join(ROOT, relative);
const SOURCE = at("marketing/mokun_website/assets/img/hand/app-icon.svg");

const MAC_SET = at("packages/swift-gui/Mokun/Assets.xcassets/AppIcon.appiconset");
const MAC_SIZES = [
  ["icon_16x16.png", 16],
  ["icon_16x16@2x.png", 32],
  ["icon_32x32.png", 32],
  ["icon_32x32@2x.png", 64],
  ["icon_128x128.png", 128],
  ["icon_128x128@2x.png", 256],
  ["icon_256x256.png", 256],
  ["icon_256x256@2x.png", 512],
  ["icon_512x512.png", 512],
  ["icon_512x512@2x.png", 1024]
];
const IPHONE_ICON = at(
  "packages/ios-gui/MokunCompanion/Assets.xcassets/AppIcon.appiconset/icon-1024.png"
);
const ANDROID_RES = at("packages/android-gui/app/src/main/res");
const TAURI_ICONS = at("apps/tauri-gui/src-tauri/icons");
const EXTENSION_ICONS = at("apps/browser-extension/public/icons");
const EXTENSION_SIZES = [16, 32, 48, 128];

const tile = readFileSync(SOURCE, "utf8");
// The tile is the drawing's first element, a rounded rect over the whole canvas.
const square = tile.replace(/(<rect [^>]*?) rx="[^"]*"/, "$1");
if (square === tile) throw new Error(`no rounded tile found in ${SOURCE}`);

const browser = await chromium.launch(
  process.env.MOKUN_CHROMIUM ? { executablePath: process.env.MOKUN_CHROMIUM } : {}
);
const page = await browser.newPage();

/** The SVG drawn at `size` × `size` CSS pixels; transparent outside the tile unless `opaque`. */
async function render(svg, size, opaque = false) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<body style="margin:0;background:transparent">${svg.replace(
      "<svg ",
      `<svg width="${size}" height="${size}" style="display:block" `
    )}</body>`
  );
  return page.screenshot({ type: "png", omitBackground: !opaque });
}

const work = mkdtempSync(path.join(tmpdir(), "mokun-icons-"));
try {
  for (const [name, size] of MAC_SIZES) {
    writeFileSync(path.join(MAC_SET, name), await render(tile, size));
  }
  console.log(`macOS     ${path.relative(ROOT, MAC_SET)}`);

  writeFileSync(IPHONE_ICON, await render(square, 1024, true));
  console.log(`iPhone    ${path.relative(ROOT, IPHONE_ICON)}`);

  writeAndroidIcons(tile, ANDROID_RES);
  console.log(`Android   ${path.relative(ROOT, ANDROID_RES)}`);

  for (const size of EXTENSION_SIZES) {
    writeFileSync(path.join(EXTENSION_ICONS, `icon-${size}.png`), await render(tile, size));
  }
  console.log(`extension ${path.relative(ROOT, EXTENSION_ICONS)}`);

  const master = path.join(work, "icon-1024.png");
  writeFileSync(master, await render(tile, 1024));
  execFileSync(
    "npm",
    ["--prefix", at("apps/tauri-gui"), "run", "tauri", "--", "icon", master, "-o", TAURI_ICONS],
    {
      stdio: "ignore"
    }
  );
  console.log(`tauri     ${path.relative(ROOT, TAURI_ICONS)}`);
} finally {
  await browser.close();
  rmSync(work, { recursive: true, force: true });
}
