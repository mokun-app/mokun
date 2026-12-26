#!/usr/bin/env node
/**
 * Line counts of the handwritten product files, shared by the two file-size
 * ratchets in `structural-debt.inventory.test.ts`: the dated waivers from
 * FILE_LENGTH_WAIVER_AT lines and the shrink-only baseline from
 * FILE_LENGTH_THRESHOLD lines.
 * `node scripts/release/file-length-ratchet.mjs --write-baseline` rewrites the
 * baseline (`npm run lint:file-length:baseline`).
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
/** @provenance contract — the module size rule in the root AGENTS.md */
export const FILE_LENGTH_THRESHOLD = 400;
/** @provenance contract — the god-file trigger in the root AGENTS.md */
export const FILE_LENGTH_WAIVER_AT = 650;
export const FILE_LENGTH_BASELINE_PATH = path.join(
  REPO_ROOT,
  "packages/runtime/src/file-length.baseline.json"
);

const PRODUCT_ROOTS = [
  "packages/runtime/src",
  "packages/host/src",
  "packages/swift-gui/Mokun",
  "apps/tauri-gui/src"
];
const SKIPPED_DIRS = new Set(["node_modules", "dist", "Resources", "Fixtures", "PreviewSupport"]);
const PRODUCT_FILE = /\.(ts|tsx|swift)$/;
// A generated file is data its generator sizes, like the files the AST scan skips.
const NOT_PRODUCT_FILE = /\.(test|generated)\.tsx?$|\.d\.ts$/;

function countLines(content) {
  if (!content) return 0;
  let count = 1;
  for (let i = 0; i < content.length; i += 1) {
    if (content.charCodeAt(i) === 10) count += 1;
  }
  return count;
}

function walkProduct(dir, out) {
  for (const name of readdirSync(dir)) {
    if (SKIPPED_DIRS.has(name)) continue;
    const abs = path.join(dir, name);
    if (statSync(abs).isDirectory()) {
      if (name.endsWith("Tests")) continue;
      // Translation catalogs are data, not logic; their size follows the UI's word count.
      if (name === "catalogs" && path.basename(dir) === "i18n") continue;
      walkProduct(abs, out);
    } else if (PRODUCT_FILE.test(name) && !NOT_PRODUCT_FILE.test(name)) {
      out.push(abs);
    }
  }
}

/** Repo-relative path → line count of every product file with at least `threshold` lines. */
export function measureFileLengths(threshold = FILE_LENGTH_THRESHOLD) {
  const lengths = {};
  for (const root of PRODUCT_ROOTS) {
    const files = [];
    walkProduct(path.join(REPO_ROOT, root), files);
    for (const abs of files) {
      const lines = countLines(readFileSync(abs, "utf8"));
      if (lines >= threshold) lengths[path.relative(REPO_ROOT, abs).replace(/\\/g, "/")] = lines;
    }
  }
  return Object.fromEntries(Object.entries(lengths).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** The baselined class: at least the threshold, below the line where a dated waiver takes over. */
export function baselinedFileLengths() {
  return Object.fromEntries(
    Object.entries(measureFileLengths()).filter(([, lines]) => lines < FILE_LENGTH_WAIVER_AT)
  );
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (entry === fileURLToPath(import.meta.url)) {
  if (!process.argv.includes("--write-baseline")) {
    console.error("usage: file-length-ratchet.mjs --write-baseline");
    process.exit(2);
  }
  const lengths = baselinedFileLengths();
  writeFileSync(FILE_LENGTH_BASELINE_PATH, `${JSON.stringify(lengths, null, 2)}\n`, "utf8");
  console.log(`file-length baseline: ${Object.keys(lengths).length} files`);
}
