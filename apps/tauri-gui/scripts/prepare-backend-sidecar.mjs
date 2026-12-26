#!/usr/bin/env node
/**
 * Stage the shared Mokun backend for the Tauri shell.
 *
 * The staged sidecar is a release artifact, not a source tree. This wraps the
 * shared `scripts/stage-backend-bundle.mjs` owner (compiled dist + target-native
 * Node + production node_modules) and adds the Tauri identity manifest.
 *
 * Dev mode (`--skip-build`, no `--release`) skips the production install and
 * relies on workspace `node_modules` resolution via the sidecar's `NODE_PATH`
 * fallback. Release mode installs per-target production deps on the build host
 * and fails closed if anything required is missing.
 *
 * The Design tab's content pack (`scripts/stage-design-pack.mjs`, a few MB
 * of pinned, digest-checked files) is staged in every mode, so a dev sidecar
 * shows the same templates and skills as a release; outside release a
 * download failure only warns (the Design tab then runs without its pack).
 *
 * Release mode (or `--assets`) also stages the on-device models into
 * `runtime/models` and the pinned `run_analysis` CPython into `python/` through
 * the same owners the macOS bundle uses (`scripts/stage-model-assets.mjs`,
 * `scripts/stage-python-runtime.mjs`). The sidecar exports the resources root
 * as `MOKUN_RESOURCES`, so the runtime finds both exactly where it does in the
 * .app. Linux and Windows targets also get the pinned LGPL ffmpeg for MP4
 * video export (`scripts/stage-ffmpeg.mjs` → `ffmpeg/`; macOS encodes through
 * AVFoundation) and whisper.cpp for transcription (`scripts/stage-whisper.mjs`
 * → `tools/bin/whisper-cli` + `runtime/models/whisper/`). Every target gets the
 * pinned Playwright Chromium (`scripts/stage-chromium.mjs` → `ms-playwright/`)
 * so exports and the browser pane work offline from the first launch, and the pinned
 * llama.cpp engine for local models (`scripts/stage-llama-cpp.mjs` → `llama-cpp/`).
 * On Windows every binary that needs it gets the C++ runtime beside it
 * (`scripts/stage-vc-runtime.mjs`). Release staging is
 * strict: a missing or unverified asset fails. Every staged folder is one of
 * `SIDECAR_RESOURCE_DIRS`, mapped by `src-tauri/tauri.release.conf.json`.
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildSidecarManifest,
  REQUIRED_SIDECAR_FILES,
  SIDECAR_MANIFEST_NAME,
  SIDECAR_RESOURCE_DIRS,
  verifySidecarManifest
} from "./sidecar-manifest.mjs";
import {
  nodeBinaryName,
  runNpm,
  stageBackendBundle,
  targetTriple
} from "../../../scripts/stage-backend-bundle.mjs";
import { recordStartupFiles } from "../../../scripts/record-startup-files.mjs";
import { stageDesignPack } from "../../../scripts/stage-design-pack.mjs";
import { stageChromium } from "../../../scripts/stage-chromium.mjs";
import { stageFfmpeg } from "../../../scripts/stage-ffmpeg.mjs";
import { stageAndCheckLlamaCpp } from "../../../scripts/stage-llama-cpp.mjs";
import { stageModelAssets } from "../../../scripts/stage-model-assets.mjs";
import { stageNode } from "../../../scripts/stage-node.mjs";
import { stagePythonRuntime } from "../../../scripts/stage-python-runtime.mjs";
import { findVcRedist, stageVcRuntime } from "../../../scripts/stage-vc-runtime.mjs";
import { stageWhisper } from "../../../scripts/stage-whisper.mjs";
import { stageSearchTools } from "../../../scripts/stage-search-tools.mjs";
import { stageSpeechModels } from "../../../scripts/stage-speech-models.mjs";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(SCRIPT_DIR, "..");
const REPO_ROOT = path.resolve(APP_DIR, "../..");
const RESOURCES_DIR = path.join(APP_DIR, "src-tauri", "resources");
const STAGE_DIR = path.join(RESOURCES_DIR, SIDECAR_RESOURCE_DIRS.runtime);
const PYTHON_DIR = path.join(RESOURCES_DIR, SIDECAR_RESOURCE_DIRS.python);
const FFMPEG_DIR = path.join(RESOURCES_DIR, SIDECAR_RESOURCE_DIRS.ffmpeg);
const LLAMA_CPP_DIR = path.join(RESOURCES_DIR, SIDECAR_RESOURCE_DIRS.llamaCpp);
const TOOLS_BIN_DIR = path.join(RESOURCES_DIR, SIDECAR_RESOURCE_DIRS.tools, "bin");
const BROWSERS_DIR = path.join(RESOURCES_DIR, SIDECAR_RESOURCE_DIRS.msPlaywright);

const argv = process.argv.slice(2);
const skipBuild = argv.includes("--skip-build");
const release = argv.includes("--release");
const forceInstall = argv.includes("--install");
const stageAssets = release || argv.includes("--assets");

function git(args) {
  return execFileSync("git", args, { cwd: REPO_ROOT, encoding: "utf8" }).trim();
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function buildHash(commit, appVersion) {
  return createHash("sha256").update(`${commit}:${appVersion}`).digest("hex").slice(0, 16);
}

function fail(message) {
  console.error(`[sidecar] ${message}`);
  process.exit(1);
}

if (!skipBuild) {
  console.error("[sidecar] building runtime, CLI, and core (tsc -b)…");
  runNpm(["run", "build"], { cwd: REPO_ROOT });
}

const cliPkg = readJson(path.join(REPO_ROOT, "packages/host/package.json"));
const runtimePkg = readJson(path.join(REPO_ROOT, "packages/runtime/package.json"));
const appPkg = readJson(path.join(APP_DIR, "package.json"));
if (cliPkg.version !== runtimePkg.version) {
  fail(`backend package versions differ: host ${cliPkg.version} vs runtime ${runtimePkg.version}`);
}

const install = release || forceInstall;
/** The Node the sidecar ships (also runs the startup-file recording below). */
let nodeExecutable = "";
try {
  // A release ships the pinned, sha256-checked Node; a dev sidecar may point
  // at another standalone Node through MOKUN_NODE_BINARY.
  nodeExecutable =
    (!release && process.env.MOKUN_NODE_BINARY) ||
    (
      await stageNode({
        root: REPO_ROOT,
        out: path.join(REPO_ROOT, ".cache", "node", "staged", nodeBinaryName())
      })
    ).binary;
  stageBackendBundle({
    root: REPO_ROOT,
    dest: STAGE_DIR,
    nodeExecutable,
    skipInstall: !install
  });
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

for (const required of REQUIRED_SIDECAR_FILES) {
  if (!existsSync(path.join(STAGE_DIR, required))) fail(`staged bundle is missing ${required}`);
}
if (release && !existsSync(path.join(STAGE_DIR, "node_modules"))) {
  fail("release mode staged no production node_modules");
}

const commit = process.env.MOKUN_COMMIT || git(["rev-parse", "HEAD"]);
const target = process.env.MOKUN_TARGET || targetTriple(process.platform, process.arch);

try {
  await stageDesignPack({ root: REPO_ROOT, runtimeDest: STAGE_DIR, strict: release });
  const startupFiles = recordStartupFiles({ runtimeDir: STAGE_DIR, nodeExecutable });
  console.error(`[sidecar] ${startupFiles.length} startup files recorded`);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
/** A staged file as the manifest records it: relative to the resources root, '/' separated. */
function resourcePath(file) {
  return path.relative(RESOURCES_DIR, file).split(path.sep).join("/");
}

let ffmpeg = null;
let whisper = null;
let chromium = null;
let llamaCpp = null;
if (stageAssets) {
  try {
    stageModelAssets({ root: REPO_ROOT, runtimeDest: STAGE_DIR, strict: release });
    await stagePythonRuntime({ root: REPO_ROOT, dest: PYTHON_DIR, target });
    // whisper.cpp builds on the target host (like the Python runtime) — the portable transcription tier.
    const transcription = await stageWhisper({
      root: REPO_ROOT,
      toolsBin: TOOLS_BIN_DIR,
      runtimeDest: STAGE_DIR,
      strict: release
    });
    // Speech models ship inside runtime/models/speech — the resource map of `runtime` carries them on every OS.
    await stageSpeechModels({ root: REPO_ROOT, runtimeDest: STAGE_DIR, strict: release });
    // Workspace search (rg) and structural search (ast-grep); macOS copies Homebrew's.
    await stageSearchTools({ root: REPO_ROOT, toolsBin: TOOLS_BIN_DIR, target, strict: release });
    if (transcription.staged) {
      whisper = {
        path: resourcePath(transcription.binary),
        sha256: transcription.sha256,
        version: transcription.version,
        model: { path: resourcePath(transcription.model), sha256: transcription.modelSha256 }
      };
    }
    const staged = await stageFfmpeg({
      root: REPO_ROOT,
      dest: FFMPEG_DIR,
      target,
      strict: release
    });
    if (staged.staged) {
      ffmpeg = {
        path: resourcePath(staged.binary),
        sha256: staged.sha256,
        version: staged.version,
        tag: staged.tag
      };
    }
    const engine = await stageAndCheckLlamaCpp({
      root: REPO_ROOT,
      dest: LLAMA_CPP_DIR,
      target,
      strict: release
    });
    if (engine.staged) {
      llamaCpp = { path: resourcePath(engine.binary), sha256: engine.sha256, tag: engine.tag };
    }
    const browsers = await stageChromium({
      root: REPO_ROOT,
      dest: BROWSERS_DIR,
      target,
      strict: release,
      // The Playwright the sidecar ships decides the revision, not the workspace copy.
      playwrightCoreDir: existsSync(path.join(STAGE_DIR, "node_modules", "playwright-core"))
        ? path.join(STAGE_DIR, "node_modules", "playwright-core")
        : path.join(REPO_ROOT, "node_modules", "playwright-core")
    });
    if (browsers.staged) {
      chromium = {
        revision: browsers.revision,
        browserVersion: browsers.browserVersion,
        executables: Object.fromEntries(
          Object.entries(browsers.executables).map(([browser, executable]) => [
            browser,
            {
              path: resourcePath(path.join(BROWSERS_DIR, ...executable.path.split("/"))),
              sha256: executable.sha256
            }
          ])
        )
      };
    }
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}
if (target.endsWith("-pc-windows-msvc") && install) {
  const { copied, missing } = stageVcRuntime({
    // CPython brings its own copy beside python.exe and loads extensions with it.
    folders: Object.values(SIDECAR_RESOURCE_DIRS)
      .filter((name) => name !== SIDECAR_RESOURCE_DIRS.python)
      .map((name) => path.join(RESOURCES_DIR, name)),
    redist: findVcRedist()
  });
  console.error(`[sidecar] C++ runtime: ${copied.length} libraries placed`);
  if (missing.length > 0) {
    const message = `C++ runtime not found in Visual Studio: ${missing.join("; ")}`;
    if (release) fail(message);
    console.error(`[sidecar] WARNING: ${message}`);
  }
}
const manifest = buildSidecarManifest({
  appVersion: appPkg.version,
  backendPackageVersion: runtimePkg.version,
  protocolVersion: 1,
  buildHash: buildHash(commit, appPkg.version),
  commit,
  target,
  node: { version: process.version.replace(/^v/, ""), arch: process.arch },
  release,
  ffmpeg,
  whisper,
  chromium,
  llamaCpp
});

const problems = verifySidecarManifest(manifest, { protocolVersion: 1, target });
if (problems.length > 0) fail(problems.join("; "));

writeFileSync(
  path.join(STAGE_DIR, SIDECAR_MANIFEST_NAME),
  `${JSON.stringify(manifest, null, 2)}\n`
);
console.error(`[sidecar] staged ${STAGE_DIR}`);
console.error(
  `[sidecar]   target=${manifest.target} buildHash=${manifest.buildHash} node=${manifest.node.version} node_modules=${install} assets=${stageAssets}`
);
