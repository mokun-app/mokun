/**
 * Shared, target-aware backend bundle staging.
 *
 * One owner for staging the compiled workspace dist, a target-native Node
 * binary, and production `node_modules` for a target platform. It reuses the
 * existing locked staging recipe (`resolve-bundle-deps.mjs` +
 * `bundle-package-lock.json`) and installs on the build host, so a macOS
 * `node_modules` is never shipped to Linux/Windows.
 *
 * Callers: `apps/tauri-gui/scripts/prepare-backend-sidecar.mjs`. The macOS
 * Swift wrapper (`scripts/bundle-runtime.sh`) still owns its own resources
 * layout (dist + node_modules); migrating it onto this module is the tracked
 * follow-up in the reuse ledger.
 *
 * Bundled assets have their own shared owners, called by both products:
 * `scripts/stage-model-assets.mjs` (EmbeddingGemma + reranker) and
 * `scripts/stage-python-runtime.mjs` (run_analysis CPython, per-target pins).
 */

import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { pruneDistTests } from "./prune-dist-tests.mjs";

/** Native binary name for the host Node. */
export function nodeBinaryName(platform = process.platform) {
  return platform === "win32" ? "node.exe" : "node";
}

/** Tauri/Rust target triple for a platform+arch pair. */
export function targetTriple(platform, arch) {
  const cpu = arch === "arm64" ? "aarch64" : "x86_64";
  const osPart =
    platform === "win32"
      ? "pc-windows-msvc"
      : platform === "darwin"
        ? "apple-darwin"
        : "unknown-linux-gnu";
  return `${cpu}-${osPart}`;
}

/** Below this size a "node" is almost certainly a launcher, not a runtime. */
const STANDALONE_NODE_MIN_BYTES = 10 * 1024 * 1024;

function run(command, args, options) {
  execFileSync(command, args, { stdio: "inherit", ...options });
}

/**
 * Run the npm CLI. On Windows npm is `npm.cmd`, and Node refuses to
 * `execFile` a `.cmd` without a shell (Windows batch-file hardening), so it is
 * launched through the shell there. All arguments are simple flags.
 */
export function runNpm(args, options = {}) {
  const windows = process.platform === "win32";
  execFileSync(windows ? "npm.cmd" : "npm", args, {
    stdio: "inherit",
    shell: windows,
    ...options
  });
}

/** OS directory tokens for Node's `process.platform` values used by prebuilds. */
function nativePlatformTokens(platform) {
  switch (platform) {
    case "linux":
      return ["linux"];
    case "win32":
      return ["win32", "windows"];
    case "darwin":
      return ["darwin", "macos"];
    case "freebsd":
      return ["freebsd"];
    default:
      return null;
  }
}

/** CPU directory tokens for Node's `process.arch` values used by prebuilds. */
export function nativeArchTokens(arch) {
  switch (arch) {
    case "x64":
      return ["x64", "x86_64", "amd64"];
    case "arm64":
      return ["arm64", "aarch64"];
    case "arm":
      return ["arm", "armv7l", "armhf"];
    case "ia32":
      return ["ia32", "x86", "i386", "i486", "i686"];
    default:
      return [arch];
  }
}

const KNOWN_ARCH_TOKENS = [
  "x64",
  "x86_64",
  "amd64",
  "arm64",
  "aarch64",
  "arm",
  "armv7l",
  "armhf",
  "ia32",
  "x86",
  "i386",
  "i486",
  "i686"
];

const NATIVE_DIR_EXPR =
  /^(linuxmusl|linux|darwin|macos|win32|windows|freebsd|android)(?:[-_]([a-z0-9_]+))?$/;

/**
 * True when a directory basename names a prebuilt payload the target cannot
 * use, e.g. `linux-arm64` when staging x64 Linux. A native package tarball
 * ships every OS/arch it supports, so the non-target copies survive `npm ci`
 * and later break packaging tools that resolve them as host libraries.
 */
export function isForeignNativeDir(name, platform, arch) {
  const platformTokens = nativePlatformTokens(platform);
  if (!platformTokens) return false;

  const match = NATIVE_DIR_EXPR.exec(name.toLowerCase());
  if (!match) return false;

  const [, os, archSuffix] = match;
  // `linuxmusl` is a different libc than a glibc Linux target.
  const osMatches = platformTokens.includes(os) && !(platform === "linux" && os === "linuxmusl");
  if (!osMatches) return true;

  if (archSuffix === undefined) return false;
  // A non-CPU suffix is an OS/ABI variant (e.g. `linux-gnu`) we keep.
  if (!KNOWN_ARCH_TOKENS.includes(archSuffix)) return false;
  return !nativeArchTokens(arch).includes(archSuffix);
}

/** sherpa-onnx-node ships each OS/arch as its own optional package: `sherpa-onnx-<darwin|linux|win>-<arch>`. */
const SHERPA_NATIVE_PACKAGE = /^sherpa-onnx-(darwin|linux|win)-(x64|arm64|arm|ia32)$/;

/** The one sherpa-onnx native package a target needs (`win32` is `win` there). */
export function sherpaNativePackageName(platform, arch) {
  return `sherpa-onnx-${platform === "win32" ? "win" : platform}-${arch}`;
}

/**
 * Fail closed when speech's engine package is installed but its native payload
 * for the target is not: the runtime would otherwise start and lose read-aloud
 * at the first use. A bundle without `sherpa-onnx-node` passes.
 */
export function assertSherpaNativePackage(nodeModulesDir, platform, arch) {
  if (!existsSync(path.join(nodeModulesDir, "sherpa-onnx-node"))) return;
  const name = sherpaNativePackageName(platform, arch);
  if (!existsSync(path.join(nodeModulesDir, name))) {
    throw new Error(`sherpa-onnx-node is bundled but ${name} is missing — speech cannot run`);
  }
}

/** Remove non-target OS/arch native payloads so the bundle only carries its target. */
export function pruneForeignNativeBinaries(nodeModulesDir, platform, arch, log) {
  if (nativePlatformTokens(platform) === null) return;

  const keepSherpa = sherpaNativePackageName(platform, arch);
  for (const entry of existsSync(nodeModulesDir) ? readdirSync(nodeModulesDir) : []) {
    if (entry !== keepSherpa && SHERPA_NATIVE_PACKAGE.test(entry))
      rmSync(path.join(nodeModulesDir, entry), { recursive: true, force: true });
  }

  // onnxruntime-node vendors every OS/arch under bin/napi-v6/<os>/<arch>/ plus
  // CUDA/TensorRT execution providers whose system dependencies are never
  // present on a build host (linuxdeploy aborts when it cannot resolve them).
  const onnxRoot = path.join(nodeModulesDir, "onnxruntime-node/bin/napi-v6");
  if (existsSync(onnxRoot)) {
    const keep = platform === "win32" ? "win32" : platform === "darwin" ? "darwin" : "linux";
    for (const entry of readdirSync(onnxRoot)) {
      const entryPath = path.join(onnxRoot, entry);
      if (entry !== keep) {
        rmSync(entryPath, { recursive: true, force: true });
        continue;
      }
      const archTokens = nativeArchTokens(arch);
      for (const archEntry of readdirSync(entryPath)) {
        const archPath = path.join(entryPath, archEntry);
        if (!archTokens.includes(archEntry)) {
          rmSync(archPath, { recursive: true, force: true });
          continue;
        }
        for (const file of readdirSync(archPath)) {
          if (/onnxruntime_providers_/i.test(file)) {
            rmSync(path.join(archPath, file), { force: true });
          }
        }
      }
    }
  }

  const walk = (dir, depth) => {
    if (depth > 2 || !existsSync(dir)) return;
    for (const entry of readdirSync(dir)) {
      const abs = path.join(dir, entry);
      let isDir = false;
      try {
        isDir = statSync(abs).isDirectory();
      } catch {
        continue;
      }
      if (!isDir) continue;
      if (isForeignNativeDir(entry, platform, arch)) {
        rmSync(abs, { recursive: true, force: true });
        continue;
      }
      walk(abs, depth + 1);
    }
  };
  walk(nodeModulesDir, 0);
  log?.("[stage] pruned non-target native binaries");
}

/**
 * Drop `node_modules/.bin` shims and dangling symlinks.
 *
 * The backend is launched as `node host-dist/bin.js`, never through a `.bin`
 * shim, and optional packages leave dangling bin entries (pruned targets,
 * skipped optional deps). Packaging tools that resolve every resource path
 * (Tauri) fail on dangling links, and the shims are dead weight regardless.
 */
function pruneShimsAndDanglingLinks(nodeModulesDir, log) {
  let removedLinks = 0;
  let removedBins = 0;
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        let resolved = false;
        try {
          resolved = existsSync(realpathSync(abs));
        } catch {
          resolved = false;
        }
        if (!resolved) {
          rmSync(abs, { force: true });
          removedLinks += 1;
        }
        continue;
      }
      if (!entry.isDirectory()) continue;
      if (entry.name === ".bin") {
        rmSync(abs, { recursive: true, force: true });
        removedBins += 1;
        continue;
      }
      walk(abs);
    }
  };
  walk(nodeModulesDir);
  log?.(`[stage] pruned ${removedBins} .bin dirs, ${removedLinks} dangling symlinks`);
}

/**
 * Fail closed when the bundled Node's built-in SQLite lacks FTS5. Mokun's
 * memory/knowledge stores create FTS5 virtual tables at boot, and a Node built
 * against SQLite < 3.50 (e.g. Node 22.14 ships SQLite 3.47) crashes the runtime
 * with `no such module: fts5` — a silent "no backend" failure at first launch.
 * Probing here turns that class into a build-time error. Skipped when staging a
 * foreign-arch binary (it cannot execute here).
 */
function assertBundledNodeFts5(nodePath, platform, log) {
  if (platform !== process.platform) return;
  const probe =
    "const {DatabaseSync}=require('node:sqlite');" +
    "const d=new DatabaseSync(':memory:');" +
    "d.exec('CREATE VIRTUAL TABLE t USING fts5(x)');";
  try {
    execFileSync(nodePath, ["-e", probe], { stdio: ["ignore", "ignore", "pipe"] });
  } catch (error) {
    const detail = error instanceof Error ? error.message.split("\n")[0] : String(error);
    throw new Error(
      `bundled Node is missing SQLite FTS5 (node:sqlite): ${detail}. The Mokun ` +
        "runtime cannot start — use a Node build with SQLite >= 3.50 (Node " +
        "22.20+/24+/26+), e.g. via MOKUN_NODE_BINARY or the bundler's Node pin."
    );
  }
  log?.("[stage] verified bundled Node SQLite FTS5 support");
}

/**
 * The project licence and the notices generated by scripts/release/third-party-notices.mjs
 * ship next to the runtime; the clients' "Open-Source Licenses" screens read them there.
 */
export const THIRD_PARTY_FILES = ["LICENSE", "THIRD_PARTY_NOTICES", "sbom.cdx.json"];

/**
 * Data the runtime reads from its own folder: the donsetch pin (repo, tag,
 * per-platform asset and SHA-256) it downloads the fetch engine by on first
 * web use (`web-donsetch-install.ts`). The macOS bundle copies it in
 * `bundle-runtime.sh`.
 */
export const RUNTIME_DATA_FILES = [["scripts/donsetch-pin.json", "donsetch-pin.json"]];

/** The terminal client, one self-contained file in `tui-dist` beside `host-dist`. */
function stageTerminalClient({ root, dest, platform, arch }) {
  run(process.execPath, [
    path.join(root, "apps/tui/build.mjs"),
    "--standalone",
    path.join(dest, "tui-dist"),
    "--platform",
    platform,
    "--arch",
    arch
  ]);
}

/**
 * Stage the backend into `dest`.
 *
 * @returns {{ nodeModules: boolean, dist: string[] }}
 */
export function stageBackendBundle({
  root,
  dest,
  platform = process.platform,
  arch = process.arch,
  nodeExecutable = process.execPath,
  skipInstall = false,
  log = console.error
}) {
  const distSources = [
    ["packages/host/dist", "host-dist"],
    ["packages/runtime/dist", "runtime-dist"],
    ["packages/core/dist", "core-dist"]
  ];
  for (const [source] of distSources) {
    const abs = path.join(root, source);
    if (!existsSync(abs)) {
      throw new Error(`missing built output ${source} — run the repo build first`);
    }
  }

  rmSync(dest, { recursive: true, force: true });
  for (const [source, target] of distSources) {
    cpSync(path.join(root, source), path.join(dest, target), { recursive: true });
    pruneDistTests(path.join(dest, target));
  }
  stageTerminalClient({ root, dest, platform, arch });
  for (const notice of THIRD_PARTY_FILES) {
    if (existsSync(path.join(root, notice)))
      cpSync(path.join(root, notice), path.join(dest, notice));
  }
  for (const [source, target] of RUNTIME_DATA_FILES) {
    if (existsSync(path.join(root, source)))
      cpSync(path.join(root, source), path.join(dest, target));
  }
  const binary = path.join(dest, nodeBinaryName(platform));
  cpSync(nodeExecutable, binary);
  const nodeBytes = statSync(binary).size;
  if (platform === process.platform && nodeBytes < STANDALONE_NODE_MIN_BYTES) {
    // Homebrew/version-manager Node splits the runtime into a small launcher
    // plus a shared library; only a standalone Node build is self-contained.
    log?.(
      `[stage] WARNING: node binary is only ${(nodeBytes / 1024).toFixed(0)} KB — ` +
        "this looks like a launcher that needs a companion library. Set MOKUN_NODE_BINARY " +
        "to a standalone Node build (CI's setup-node is standalone) before packaging."
    );
  }
  log?.(`[stage] node → ${path.basename(binary)} (${(nodeBytes / (1024 * 1024)).toFixed(1)} MB)`);
  assertBundledNodeFts5(binary, platform, log);

  let nodeModules = false;
  if (!skipInstall) {
    const stage = mkdtempSync(path.join(os.tmpdir(), "mokun-backend-stage-"));
    try {
      cpSync(path.join(root, "packages/host/package.json"), path.join(stage, "package.json"), {
        recursive: false
      });
      run(process.execPath, [
        path.join(root, "scripts/resolve-bundle-deps.mjs"),
        root,
        path.join(stage, "package.json"),
        path.join(root, "packages/runtime/package.json"),
        path.join(stage, "bundle-dep-versions.json")
      ]);
      const stagePackages = path.join(stage, "packages");
      cpSync(path.join(root, "packages/core"), path.join(stagePackages, "core"), {
        recursive: true
      });
      cpSync(path.join(root, "packages/runtime"), path.join(stagePackages, "runtime"), {
        recursive: true
      });
      cpSync(path.join(root, "packages/codegraph"), path.join(stagePackages, "codegraph"), {
        recursive: true
      });
      const bundleLock = path.join(root, "scripts/bundle-package-lock.json");
      if (!existsSync(bundleLock)) {
        throw new Error("scripts/bundle-package-lock.json is required for reproducible staging");
      }
      cpSync(bundleLock, path.join(stage, "package-lock.json"));
      // onnxruntime-node's postinstall downloads CUDA/TensorRT execution
      // providers by default; those .so/.dll files depend on system CUDA
      // libraries that no build host has, and the bundler aborts when it cannot
      // resolve them. CPU inference needs none of them.
      const installEnv = { ...process.env, ONNXRUNTIME_NODE_INSTALL: "skip" };
      try {
        runNpm(["ci", "--omit=dev", "--install-links", "--no-audit", "--no-fund"], {
          cwd: stage,
          env: installEnv
        });
      } catch {
        // The bundle lock is generated on the maintainer's platform; a target
        // runner may not be able to satisfy it verbatim (platform-gated
        // optional deps). Fall back to a resolve-on-host install and warn.
        log?.(
          "[stage] WARNING: locked staging install failed; falling back to npm install " +
            "(non-locked for this run). Regenerate scripts/bundle-package-lock.json for the target."
        );
        runNpm(["install", "--omit=dev", "--install-links", "--no-audit", "--no-fund"], {
          cwd: stage,
          env: installEnv
        });
      }
      const stagedModules = path.join(stage, "node_modules");
      if (!existsSync(stagedModules)) throw new Error("staging install produced no node_modules");
      cpSync(stagedModules, path.join(dest, "node_modules"), { recursive: true });
      nodeModules = true;
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  }

  if (nodeModules) {
    const nodeModulesDir = path.join(dest, "node_modules");
    pruneForeignNativeBinaries(nodeModulesDir, platform, arch, log);
    assertSherpaNativePackage(nodeModulesDir, platform, arch);
    pruneShimsAndDanglingLinks(nodeModulesDir, log);
    run(process.execPath, [path.join(root, "scripts/bundle-backend-js.mjs"), dest]);
  }

  return { nodeModules, dist: distSources.map(([, target]) => target) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [, , destArg, rootArg] = process.argv;
  if (!destArg) {
    console.error("usage: stage-backend-bundle.mjs <dest> [repoRoot]");
    process.exit(1);
  }
  const root = rootArg ? path.resolve(rootArg) : path.resolve(process.cwd());
  const summary = stageBackendBundle({ root, dest: path.resolve(destArg) });
  console.error(`[stage] staged ${summary.dist.join(", ")} (node_modules: ${summary.nodeModules})`);
}
