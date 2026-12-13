#!/usr/bin/env node
/**
 * Pixel diff — compares each captured Tauri screen against its Swift
 * baseline. Reports full-frame mean absolute RGB error and the percentage of
 * pixels whose largest channel delta exceeds 12/32. A coarse average-color
 * grid hid displaced controls, so it is intentionally not an acceptance gate.
 *
 * Usage: node scripts/parity-captures/diff-pixels.mjs [screen ...]
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DIFF_DIR = path.join(SCRIPT_DIR, "diff");
const manifest = JSON.parse(readFileSync(path.join(SCRIPT_DIR, "parity-manifest.json"), "utf8"));
mkdirSync(DIFF_DIR, { recursive: true });

/** Baseline map: tauri screen → [swift capture, theme]. */
const PAIRS = {
  welcome: ["00-welcome.png", "light"],
  "chat-populated": ["03-code-inspector.png", "light"],
  "chat-empty": ["01-code-main.png", "light"],
  "switcher-popover": ["09-switcher-popover.png", "light"],
  providers: ["10-providers.png", "light"],
  mcp: ["11-mcp.png", "light"],
  memory: ["12-memory.png", "light"],
  skills: ["13-skills.png", "light"],
  docsync: ["14-docsync.png", "light"],
  settings: ["16-settings-models.png", "light"],
  // Swift 46-dark-settings is a light Appearance capture despite its name;
  // 16/17/18 are identical Models frames.
  "settings-appearance": ["46-dark-settings.png", "light"],
  "code-no-inspector": ["02-code-no-inspector.png", "light"],
  "chat-transcript": ["33-chat-surface-main.png", "light"],
  "dark-chat-transcript": ["49-dark-chat-scrolled.png", "dark"],
  "find-in-thread": ["40-find-in-thread.png", "light"],
  "skills-popover": ["36-skills-popover.png", "light"],
  "mcp-popover": ["37-mcp-popover.png", "light"],
  "chat-tools-popover": ["38-chat-tools-popover.png", "light"],
  "inspector-files": ["04-inspector-tab-0.png", "light"],
  "inspector-runlog": ["05-inspector-tab-1.png", "light"],
  "inspector-overview": ["06-inspector-tab-2.png", "light"],
  "inspector-media-code": ["07-inspector-tab-3.png", "light"],
  projects: ["34-projects.png", "light"],
  "dark-chat": ["47-dark-chat-empty.png", "dark"]
  // "dark-providers" has no Swift dark baseline — reviewed visually only.
};

function loadPng(file) {
  if (!existsSync(file)) return null;
  return PNG.sync.read(readFileSync(file));
}

function sample(img, x, y) {
  if (!img) return null;
  const idx = (img.width * y + x) << 2;
  return [img.data[idx], img.data[idx + 1], img.data[idx + 2]];
}

function delta(a, b) {
  if (!a || !b) return Number.NaN;
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function pixelMetrics(reference, candidate) {
  if (reference.width !== candidate.width || reference.height !== candidate.height) {
    return null;
  }
  let absolute = 0;
  let changed = 0;
  let stronglyChanged = 0;
  const pixels = reference.width * reference.height;
  for (let index = 0; index < reference.data.length; index += 4) {
    const red = Math.abs(reference.data[index] - candidate.data[index]);
    const green = Math.abs(reference.data[index + 1] - candidate.data[index + 1]);
    const blue = Math.abs(reference.data[index + 2] - candidate.data[index + 2]);
    const maximum = Math.max(red, green, blue);
    absolute += red + green + blue;
    if (maximum > 12) changed += 1;
    if (maximum > 32) stronglyChanged += 1;
  }
  return {
    meanAbsolute: absolute / (pixels * 3),
    changedPercent: (changed / pixels) * 100,
    stronglyChangedPercent: (stronglyChanged / pixels) * 100
  };
}

function writeHeatmap(name, reference, candidate) {
  const output = new PNG({ width: reference.width, height: reference.height });
  for (let index = 0; index < reference.data.length; index += 4) {
    const red = Math.abs(reference.data[index] - candidate.data[index]);
    const green = Math.abs(reference.data[index + 1] - candidate.data[index + 1]);
    const blue = Math.abs(reference.data[index + 2] - candidate.data[index + 2]);
    const maximum = Math.max(red, green, blue);
    if (maximum <= 12) {
      const luminance = Math.round(
        (reference.data[index] + reference.data[index + 1] + reference.data[index + 2]) / 3
      );
      const quiet = Math.round(luminance * 0.16);
      output.data[index] = quiet;
      output.data[index + 1] = quiet;
      output.data[index + 2] = quiet;
    } else {
      output.data[index] = Math.min(255, maximum * 4);
      output.data[index + 1] = Math.min(120, green * 2);
      output.data[index + 2] = Math.min(255, 80 + blue * 3);
    }
    output.data[index + 3] = 255;
  }
  writeFileSync(path.join(DIFF_DIR, `${name}.png`), PNG.sync.write(output));
}

const args = process.argv.slice(2);
const only = args.length > 0 ? args : Object.keys(PAIRS);

let failures = 0;
const report = [];
for (const screen of only) {
  const pair = PAIRS[screen];
  if (!pair) continue;
  const [swiftName, theme] = pair;
  const swiftPng = loadPng(path.join(SCRIPT_DIR, "swift", swiftName));
  const tauriPng = loadPng(path.join(SCRIPT_DIR, "tauri", `${screen}.png`));
  if (!swiftPng || !tauriPng) {
    console.log(
      `SKIP  ${screen} — missing capture (swift=${Boolean(swiftPng)} tauri=${Boolean(tauriPng)})`
    );
    report.push({ screen, status: "SKIP" });
    continue;
  }

  const swiftBg = sample(swiftPng, 900, 30);
  const tauriBg = sample(tauriPng, 900, 30);
  const bgDelta = delta(swiftBg, tauriBg);
  const bgPin = manifest.palettePins[theme].windowBackground.replace("#", "");
  const pinRgb = [
    parseInt(bgPin.slice(0, 2), 16),
    parseInt(bgPin.slice(2, 4), 16),
    parseInt(bgPin.slice(4, 6), 16)
  ];
  const pinDelta = delta(pinRgb, tauriBg);

  const metrics = pixelMetrics(swiftPng, tauriPng);
  if (!metrics) {
    failures += 1;
    console.log(
      `DIFF  ${screen.padEnd(20)} dimensions=${tauriPng.width}×${tauriPng.height} ` +
        `expected=${swiftPng.width}×${swiftPng.height}`
    );
    report.push({
      screen,
      status: "DIFF",
      dimensions: [tauriPng.width, tauriPng.height],
      expectedDimensions: [swiftPng.width, swiftPng.height]
    });
    continue;
  }

  const status =
    metrics.meanAbsolute <= 2 && metrics.changedPercent <= 2
      ? "MATCH"
      : metrics.meanAbsolute <= 8 && metrics.changedPercent <= 15
        ? "CLOSE"
        : "DIFF";
  if (status === "DIFF") failures += 1;
  writeHeatmap(screen, swiftPng, tauriPng);
  report.push({ screen, swift: swiftName, theme, status, ...metrics, bgDelta, pinDelta });
  console.log(
    `${status.padEnd(5)} ${screen.padEnd(20)} mae=${metrics.meanAbsolute.toFixed(2)} ` +
      `changed=${metrics.changedPercent.toFixed(2)}% strong=${metrics.stronglyChangedPercent.toFixed(2)}% ` +
      `bgΔ=${bgDelta.toFixed(1)} pinΔ=${pinDelta.toFixed(1)}`
  );
}

if (args.length === 0 || args.some((screen) => manifest.unpairedCaptures?.[screen])) {
  for (const [screen, details] of Object.entries(manifest.unpairedCaptures ?? {})) {
    if (args.length > 0 && !args.includes(screen)) continue;
    console.log(`UNPAIRED ${screen.padEnd(17)} ${details.reason}`);
    report.push({ screen, status: "UNPAIRED", ...details });
  }
}
writeFileSync(path.join(DIFF_DIR, "diff-report.json"), `${JSON.stringify(report, null, 2)}\n`);
if (failures > 0) process.exitCode = 1;
