/**
 * Sidecar manifest build/verify — pure functions, no filesystem side effects
 * beyond reading. The staged backend bundle is a release artifact, not a
 * source tree: this module owns its identity record so builds fail closed
 * when required pieces are missing or the platform is wrong.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { STAGED_BROWSERS } from "../../../scripts/stage-chromium.mjs";
import { shipsFfmpeg } from "../../../scripts/stage-ffmpeg.mjs";
import { transcribesWithWhisper } from "../../../scripts/stage-whisper.mjs";

export const SIDECAR_MANIFEST_NAME = "manifest.json";
export const SIDECAR_SCHEMA_VERSION = 1;

/**
 * Folders `prepare-backend-sidecar.mjs` stages under `src-tauri/resources/`.
 * `tauri.release.conf.json` maps each one to the same name in the installed
 * resources root, which the sidecar hands the runtime as `MOKUN_RESOURCES`.
 */
export const SIDECAR_RESOURCE_DIRS = Object.freeze({
  runtime: "runtime",
  python: "python",
  ffmpeg: "ffmpeg",
  // The engine for local chat models.
  llamaCpp: "llama-cpp",
  // whisper-cli in tools/bin (`getBundledToolsRoot` in the runtime).
  tools: "tools",
  // Playwright Chromium in its registry layout (`ensure-browsers.ts`).
  msPlaywright: "ms-playwright"
});

/**
 * Required files inside the staged runtime root. The knowledge index worker is
 * listed because a runtime without it still starts: the index silently runs on
 * the main thread again.
 */
export const REQUIRED_SIDECAR_FILES = [
  "host-dist/bin.js",
  "tui-dist/main.mjs",
  "runtime-dist/index.js",
  "runtime-dist/project-knowledge/project-knowledge-worker.js"
];

const REQUIRED_STRING_FIELDS = ["appVersion", "backendPackageVersion", "buildHash", "target"];

export function buildSidecarManifest({
  appVersion,
  backendPackageVersion,
  protocolVersion,
  buildHash,
  commit,
  target,
  node,
  release = false,
  ffmpeg = null,
  whisper = null,
  chromium = null,
  llamaCpp = null
}) {
  return {
    schemaVersion: SIDECAR_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    appVersion,
    backendPackageVersion,
    protocolVersion,
    buildHash,
    commit,
    target,
    node,
    release,
    // { path (relative to the resources root), sha256, version, tag } when staged.
    ffmpeg,
    // { path, sha256, version, model: { path, sha256 } } when staged (paths as for ffmpeg).
    whisper,
    // { revision, browserVersion, executables: { chromium, chromium-headless-shell: { path, sha256 } } }.
    chromium,
    // { path, sha256, tag } when staged (paths as for ffmpeg).
    llamaCpp
  };
}

/**
 * Validate a staged manifest. Returns a list of human-readable problems; an
 * empty list means the manifest is acceptable.
 */
export function verifySidecarManifest(manifest, expectations = {}) {
  const problems = [];
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    return ["manifest is not an object"];
  }
  if (manifest.schemaVersion !== SIDECAR_SCHEMA_VERSION) {
    problems.push(
      `unsupported schemaVersion ${String(manifest.schemaVersion)} (expected ${SIDECAR_SCHEMA_VERSION})`
    );
  }
  for (const field of REQUIRED_STRING_FIELDS) {
    if (typeof manifest[field] !== "string" || manifest[field].length === 0) {
      problems.push(`missing required field: ${field}`);
    }
  }
  if (!Number.isInteger(manifest.protocolVersion) || manifest.protocolVersion < 1) {
    problems.push("protocolVersion must be a positive integer");
  }
  const node = manifest.node;
  if (
    !node ||
    typeof node !== "object" ||
    typeof node.version !== "string" ||
    typeof node.arch !== "string"
  ) {
    problems.push("node must record { version, arch }");
  }
  const ffmpeg = manifest.ffmpeg;
  if (ffmpeg !== undefined && ffmpeg !== null) {
    if (
      typeof ffmpeg !== "object" ||
      typeof ffmpeg.path !== "string" ||
      !isSha256(ffmpeg.sha256) ||
      typeof ffmpeg.version !== "string" ||
      typeof ffmpeg.tag !== "string"
    ) {
      problems.push("ffmpeg must record { path, sha256, version, tag }");
    }
  } else if (
    manifest.release === true &&
    typeof manifest.target === "string" &&
    shipsFfmpeg(manifest.target)
  ) {
    // Linux/Windows releases ship the pinned ffmpeg for MP4 export; macOS uses AVFoundation.
    problems.push(`release for ${String(manifest.target)} staged no ffmpeg (MP4 video export)`);
  }
  const whisper = manifest.whisper;
  if (whisper !== undefined && whisper !== null) {
    if (
      typeof whisper !== "object" ||
      typeof whisper.path !== "string" ||
      !isSha256(whisper.sha256) ||
      typeof whisper.version !== "string" ||
      !whisper.model ||
      typeof whisper.model.path !== "string" ||
      !isSha256(whisper.model.sha256)
    ) {
      problems.push("whisper must record { path, sha256, version, model: { path, sha256 } }");
    }
  } else if (
    manifest.release === true &&
    typeof manifest.target === "string" &&
    transcribesWithWhisper(manifest.target)
  ) {
    // No platform helper on Linux/Windows: without whisper-cli audio/video cannot be transcribed.
    problems.push(
      `release for ${String(manifest.target)} staged no whisper-cli (audio/video transcription)`
    );
  }
  const chromium = manifest.chromium;
  if (chromium !== undefined && chromium !== null) {
    const executables = chromium.executables;
    if (
      typeof chromium !== "object" ||
      typeof chromium.revision !== "string" ||
      typeof chromium.browserVersion !== "string" ||
      !executables ||
      !STAGED_BROWSERS.every(
        (browser) =>
          typeof executables[browser]?.path === "string" && isSha256(executables[browser]?.sha256)
      )
    ) {
      problems.push(
        "chromium must record { revision, browserVersion, executables: { chromium, chromium-headless-shell: { path, sha256 } } }"
      );
    }
  } else if (manifest.release === true) {
    // Exports, the browser pane and verify all launch it; without it a fresh install downloads ~320 MB on first use.
    problems.push(
      `release for ${String(manifest.target)} staged no Chromium (design exports, browser pane)`
    );
  }
  problems.push(...llamaCppProblems(manifest));
  if (
    expectations.protocolVersion !== undefined &&
    manifest.protocolVersion !== expectations.protocolVersion
  ) {
    problems.push(
      `protocol mismatch: manifest ${String(manifest.protocolVersion)} != expected ${String(expectations.protocolVersion)}`
    );
  }
  if (expectations.target !== undefined && manifest.target !== expectations.target) {
    problems.push(
      `target mismatch: manifest ${String(manifest.target)} != expected ${String(expectations.target)}`
    );
  }
  if (expectations.buildHash !== undefined && manifest.buildHash !== expectations.buildHash) {
    problems.push("buildHash does not match the built CLI");
  }
  return problems;
}

/** Every release ships the engine: a client offers local models on all platforms. */
function llamaCppProblems(manifest) {
  const engine = manifest.llamaCpp;
  if (engine === undefined || engine === null) {
    return manifest.release === true
      ? [`release for ${String(manifest.target)} staged no llama.cpp (local models)`]
      : [];
  }
  const complete =
    typeof engine.path === "string" && isSha256(engine.sha256) && typeof engine.tag === "string";
  return complete ? [] : ["llamaCpp must record { path, sha256, tag }"];
}

function isSha256(value) {
  return /^[0-9a-f]{64}$/.test(String(value));
}

/** Files the manifest records, as { label, path (relative to the resources root), sha256 }. */
export function recordedSidecarFiles(manifest) {
  const files = [];
  if (manifest?.ffmpeg?.path) {
    files.push({ label: "ffmpeg", path: manifest.ffmpeg.path, sha256: manifest.ffmpeg.sha256 });
  }
  if (manifest?.llamaCpp?.path) {
    files.push({
      label: "llama-server",
      path: manifest.llamaCpp.path,
      sha256: manifest.llamaCpp.sha256
    });
  }
  if (manifest?.whisper?.path) {
    files.push({
      label: "whisper-cli",
      path: manifest.whisper.path,
      sha256: manifest.whisper.sha256
    });
  }
  for (const browser of STAGED_BROWSERS) {
    const executable = manifest?.chromium?.executables?.[browser];
    if (executable?.path) {
      files.push({ label: browser, path: executable.path, sha256: executable.sha256 });
    }
  }
  if (manifest?.whisper?.model?.path) {
    files.push({
      label: "whisper model",
      path: manifest.whisper.model.path,
      sha256: manifest.whisper.model.sha256
    });
  }
  return files;
}

/** Every recorded file must be on disk under `resourcesRoot`, byte-identical to the record. */
export function recordedSidecarFileProblems(manifest, resourcesRoot) {
  const problems = [];
  for (const file of recordedSidecarFiles(manifest)) {
    const absolute = path.join(resourcesRoot, file.path);
    if (!existsSync(absolute)) {
      problems.push(`${file.label} recorded but missing: ${absolute}`);
    } else if (createHash("sha256").update(readFileSync(absolute)).digest("hex") !== file.sha256) {
      problems.push(`${file.label} digest does not match the manifest: ${absolute}`);
    }
  }
  return problems;
}

/** Compute the target triple Tauri expects for an external binary. */
export function sidecarBinaryName(baseName, arch, platform) {
  const target = `${arch === "arm64" ? "aarch64" : "x86_64"}-${platform === "win32" ? "pc-windows-msvc" : platform === "darwin" ? "apple-darwin" : "unknown-linux-gnu"}`;
  return platform === "win32" ? `${baseName}-${target}.exe` : `${baseName}-${target}`;
}
