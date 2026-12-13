#!/usr/bin/env node
/**
 * Validate the staged sidecar manifest against the expected protocol and
 * target. Consumed by the Tauri release job; must fail closed.
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  recordedSidecarFileProblems,
  SIDECAR_MANIFEST_NAME,
  verifySidecarManifest
} from "./sidecar-manifest.mjs";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(SCRIPT_DIR, "..");

const stageDir =
  process.env.MOKUN_SIDECAR_DIR || path.join(APP_DIR, "src-tauri", "resources", "runtime");
const manifestPath = path.join(stageDir, SIDECAR_MANIFEST_NAME);

if (!existsSync(manifestPath)) {
  console.error(`[sidecar-verify] missing manifest: ${manifestPath}`);
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const expectations = { protocolVersion: 1 };
if (process.env.MOKUN_TARGET) expectations.target = process.env.MOKUN_TARGET;
if (process.env.MOKUN_BUILD_HASH) expectations.buildHash = process.env.MOKUN_BUILD_HASH;

// Recorded files (ffmpeg, whisper-cli + model, both Chromium executables) must be on disk, byte-identical to the
// record (resources root = the runtime's parent).
const problems = [
  ...verifySidecarManifest(manifest, expectations),
  ...recordedSidecarFileProblems(manifest, path.dirname(stageDir))
];
if (problems.length > 0) {
  console.error("[sidecar-verify] failed:");
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(
  `[sidecar-verify] ok target=${manifest.target} buildHash=${manifest.buildHash} protocol=${manifest.protocolVersion}`
);
