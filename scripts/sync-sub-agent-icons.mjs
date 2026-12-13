#!/usr/bin/env node
// Copies the canonical sub-agent icons (design/sub-agent-icons/<key>.svg) into the Mac and iOS
// asset catalogs and the Tauri public folder. `--check` lists differences and exits 1 without writing.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PREFIX = "sub-agent-";
const CATALOGS = [
  "packages/swift-gui/Mokun/Assets.xcassets",
  "packages/ios-gui/MokunCompanion/Assets.xcassets"
];
const TAURI_DIR = "apps/tauri-gui/public/sub-agent-icons";

export function contractKeys(root = ROOT) {
  const contract = JSON.parse(
    readFileSync(path.join(root, "contracts/sub-agent-icons.json"), "utf8")
  );
  return contract.icons.map((icon) => icon.key);
}

export function imagesetContents(key) {
  return (
    JSON.stringify(
      {
        images: [{ filename: `${key}.svg`, idiom: "universal" }],
        info: { author: "xcode", version: 1 },
        properties: { "preserves-vector-representation": true }
      },
      null,
      2
    ) + "\n"
  );
}

/** Every file the sync owns, as relative path -> expected content. */
export function expectedFiles(root = ROOT) {
  const files = new Map();
  for (const key of contractKeys(root)) {
    const svg = readFileSync(path.join(root, "design/sub-agent-icons", `${key}.svg`));
    for (const catalog of CATALOGS) {
      const dir = `${catalog}/${PREFIX}${key}.imageset`;
      files.set(`${dir}/${key}.svg`, svg);
      files.set(`${dir}/Contents.json`, Buffer.from(imagesetContents(key)));
    }
    files.set(`${TAURI_DIR}/${key}.svg`, svg);
  }
  return files;
}

function listFiles(root, rel) {
  const abs = path.join(root, rel);
  if (!existsSync(abs)) return [];
  return readdirSync(abs, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? listFiles(root, `${rel}/${entry.name}`) : [`${rel}/${entry.name}`]
  );
}

function ownedFilesOnDisk(root) {
  const owned = [];
  for (const catalog of CATALOGS) {
    const abs = path.join(root, catalog);
    if (!existsSync(abs)) continue;
    for (const entry of readdirSync(abs)) {
      if (entry.startsWith(PREFIX) && entry.endsWith(".imageset"))
        owned.push(...listFiles(root, `${catalog}/${entry}`));
    }
  }
  owned.push(...listFiles(root, TAURI_DIR));
  return owned;
}

/** Differences between disk and the canonical set: missing, outdated and stale relative paths. */
export function diffIcons(root = ROOT) {
  const expected = expectedFiles(root);
  const missing = [];
  const outdated = [];
  for (const [rel, content] of expected) {
    const abs = path.join(root, rel);
    if (!existsSync(abs)) missing.push(rel);
    else if (!readFileSync(abs).equals(content)) outdated.push(rel);
  }
  const stale = ownedFilesOnDisk(root).filter((rel) => !expected.has(rel));
  return { missing, outdated, stale };
}

export function syncIcons(root = ROOT) {
  const { stale } = diffIcons(root);
  for (const [rel, content] of expectedFiles(root)) {
    const abs = path.join(root, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  }
  for (const rel of stale) rmSync(path.join(root, rel), { force: true });
  for (const catalog of CATALOGS) {
    const abs = path.join(root, catalog);
    if (!existsSync(abs)) continue;
    for (const entry of readdirSync(abs)) {
      const dir = path.join(abs, entry);
      if (entry.startsWith(PREFIX) && entry.endsWith(".imageset") && readdirSync(dir).length === 0)
        rmSync(dir, { recursive: true });
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--check")) {
    const { missing, outdated, stale } = diffIcons();
    const lines = [
      ...missing.map((p) => `missing  ${p}`),
      ...outdated.map((p) => `outdated ${p}`),
      ...stale.map((p) => `stale    ${p}`)
    ];
    if (lines.length > 0) {
      console.error(`${lines.join("\n")}\nRun: node scripts/sync-sub-agent-icons.mjs`);
      process.exit(1);
    }
    console.log("sub-agent icons are in sync");
  } else {
    syncIcons();
    console.log(`synced ${contractKeys().length} sub-agent icons`);
  }
}
