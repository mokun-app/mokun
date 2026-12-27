#!/usr/bin/env node
/**
 * Line counts of the handwritten product files, shared by the two file-size
 * ratchets in `structural-debt.inventory.test.ts`: the dated waivers from
 * FILE_LENGTH_WAIVER_AT lines and the shrink-only baseline from
 * FILE_LENGTH_THRESHOLD lines.
 * Rust files have no waivers: every one from the threshold on is baselined, and
 * a Rust row must equal the real count, so a shrunk file lowers its row.
 * `node scripts/release/file-length-ratchet.mjs --write-baseline` rewrites the
 * baseline (`npm run lint:file-length:baseline`).
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RUST_ROOT, isRustProductFile } from "./rust-source-scan.mjs";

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
  "apps/tauri-gui/src",
  "apps/tui/src",
  RUST_ROOT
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
      if (name.endsWith("Tests") || (name === "tests" && dir.includes("src-tauri"))) continue;
      // Translation catalogs are data, not logic; their size follows the UI's word count.
      if (name === "catalogs" && path.basename(dir) === "i18n") continue;
      walkProduct(abs, out);
    } else if (
      isRustProductFile(name) ||
      (PRODUCT_FILE.test(name) && !NOT_PRODUCT_FILE.test(name))
    ) {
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

const isRustKey = (key) => key.split("#")[0].endsWith(".rs");

/** Files from the waiver line on that a dated waiver may carry (Rust files are baselined instead). */
export function waiverFileLengths() {
  return Object.keys(measureFileLengths(FILE_LENGTH_WAIVER_AT)).filter((file) => !isRustKey(file));
}

/** The baselined class: from the threshold on, below the waiver line except for Rust. */
export function baselinedFileLengths() {
  return Object.fromEntries(
    Object.entries(measureFileLengths()).filter(
      ([file, lines]) => isRustKey(file) || lines < FILE_LENGTH_WAIVER_AT
    )
  );
}

/** Measured entries that are new or longer than their row (file or `file#function` keys). */
export function grownRows(current, baseline) {
  return Object.entries(current)
    .filter(([key, lines]) => lines > (baseline[key] ?? 0))
    .map(([key, lines]) => `${key}: ${lines} > baseline ${baseline[key] ?? 0}`);
}

/** Rows whose entry left the class, and Rust rows above the real count. */
export function staleRows(current, baseline) {
  return Object.entries(baseline)
    .filter(([key, lines]) => !(key in current) || (isRustKey(key) && current[key] < lines))
    .map(([key, lines]) => `${key}: ${current[key] ?? "gone"} < baseline ${lines}`);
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
