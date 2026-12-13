/**
 * Stage whisper.cpp for the portable transcription tier — the one owner for
 * every product (macOS `bundle-runtime.sh`, Tauri `prepare-backend-sidecar.mjs`).
 * Builds `whisper-cli` from the pinned source on the TARGET host (static, no
 * ffmpeg, a portable CPU baseline — see `whisperCmakeArgs`) and copies it with
 * the pinned model:
 *
 *   <toolsBin>/whisper-cli[.exe]
 *   <runtimeDest>/models/whisper/<model file>
 *
 * Source tarball and model are verified against scripts/whisper-pin.json; a
 * mismatch always fails. A missing toolchain (cmake / C++ compiler) fails only
 * in strict mode — the runtime then reports transcription as unavailable.
 * `toolsBin` exists afterwards (empty when nothing was staged) so the Tauri
 * resource mapping of `tools/` always has a source.
 *
 * CLI: node scripts/stage-whisper.mjs --tools <dir> --runtime <dir> [--strict]
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, createReadStream, existsSync, mkdirSync, readFileSync } from "node:fs";
import { chmod, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

function sha256(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    createReadStream(file)
      .on("data", (chunk) => hash.update(chunk))
      .on("end", () => resolve(hash.digest("hex")))
      .on("error", reject);
  });
}

async function download(url, target) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  mkdirSync(path.dirname(target), { recursive: true });
  await writeFile(target, Buffer.from(await response.arrayBuffer()));
}

async function verified(url, target, digest, label) {
  if (!existsSync(target)) await download(url, target);
  const actual = await sha256(target);
  if (actual !== digest) throw new Error(`${label} digest mismatch: ${actual} ≠ ${digest}`);
  return target;
}

/**
 * Targets whose only speech engine is whisper.cpp: Linux and Windows have no
 * platform helper (macOS transcribes with SpeechAnalyzer first).
 */
export function transcribesWithWhisper(target) {
  return target.endsWith("-unknown-linux-gnu") || target.endsWith("-pc-windows-msvc");
}

/** The app's macOS floor — `MACOSX_DEPLOYMENT_TARGET` of `packages/swift-gui/Mokun.xcodeproj`. */
export const MACOS_DEPLOYMENT_TARGET = "26.0";

/**
 * cmake configure arguments for a whisper-cli that runs on every machine of
 * its target, not only on the build host. ggml's defaults tune for the builder:
 * `GGML_NATIVE` compiles `-march=native` / `-mcpu=native` (AVX-512 from a CI
 * runner, SME from an M4 — SIGILL on other CPUs), OpenMP links `libgomp.so.1` /
 * `vcomp140.dll` that no installer ships, MSVC links the VC++ runtime DLLs, and
 * macOS takes the SDK's version as the minimum. Here:
 *
 * - x86_64: x86-64-v3 (AVX2/FMA/F16C/BMI2), pinned explicitly because ggml's
 *   own default drops to SSE2 when `SOURCE_DATE_EPOCH` is set; AVX-512 off.
 * - Linux arm64: plain armv8-a NEON. macOS arm64: the toolchain's default
 *   (apple-m1). Windows arm64: clang-cl — ggml refuses MSVC for ARM.
 * - ggml's own threadpool instead of OpenMP; static MSVC runtime.
 *
 * Only libc / libstdc++ (Linux), system DLLs (Windows) and system frameworks
 * (macOS) remain as dependencies.
 */
export function whisperCmakeArgs(platform, arch) {
  const args = [
    "-DCMAKE_BUILD_TYPE=Release",
    "-DBUILD_SHARED_LIBS=OFF",
    "-DWHISPER_BUILD_TESTS=OFF",
    "-DWHISPER_BUILD_SERVER=OFF",
    "-DWHISPER_SDL2=OFF",
    "-DWHISPER_FFMPEG=OFF",
    "-DGGML_NATIVE=OFF",
    "-DGGML_OPENMP=OFF"
  ];
  if (arch === "x64") {
    args.push(
      "-DGGML_SSE42=ON",
      "-DGGML_AVX=ON",
      "-DGGML_AVX2=ON",
      "-DGGML_BMI2=ON",
      "-DGGML_AVX_VNNI=OFF",
      "-DGGML_AVX512=OFF"
    );
    // MSVC has no FMA/F16C switches: /arch:AVX2 implies both.
    if (platform !== "win32") args.push("-DGGML_FMA=ON", "-DGGML_F16C=ON");
  }
  if (arch === "arm64" && platform === "linux") args.push("-DGGML_CPU_ARM_ARCH=armv8-a");
  if (platform === "win32") {
    // whisper.cpp's cmake_minimum_required(3.5) leaves CMP0091 unset — without
    // NEW the runtime-library setting is ignored and /MD wins.
    args.push("-DCMAKE_POLICY_DEFAULT_CMP0091=NEW", "-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded");
    // The Visual Studio generator builds for the host unless told otherwise: name the platform.
    args.push("-A", arch === "arm64" ? "ARM64" : "x64");
    if (arch === "arm64") args.push("-T", "ClangCL");
  }
  if (platform === "darwin") args.push(`-DCMAKE_OSX_DEPLOYMENT_TARGET=${MACOS_DEPLOYMENT_TARGET}`);
  return args;
}

/**
 * Build directory per target and configure arguments: a changed flag never
 * reuses a stale binary, and a cache shared through a bind mount (the Docker
 * builds) never hands one target another target's build.
 */
export function whisperBuildDirName(platform, arch, args) {
  const key = createHash("sha256")
    .update(JSON.stringify({ platform, arch, args }))
    .digest("hex")
    .slice(0, 12);
  return `build-${platform}-${arch}-${key}`;
}

/**
 * @returns {Promise<{ staged: boolean, reason?: string, binary?: string, sha256?: string,
 *   version?: string, model?: string, modelSha256?: string }>}
 */
export async function stageWhisper({
  root,
  toolsBin,
  runtimeDest,
  strict = false,
  log = console.error
}) {
  const pin = JSON.parse(readFileSync(path.join(root, "scripts", "whisper-pin.json"), "utf8"));
  const version = pin.version.replace(/^v/, "");
  const cache = path.join(root, ".cache", "whisper");
  const exe = process.platform === "win32" ? "whisper-cli.exe" : "whisper-cli";
  mkdirSync(toolsBin, { recursive: true });
  try {
    const tarball = await verified(
      pin.sourceUrl,
      path.join(cache, `whisper.cpp-${pin.version}.tar.gz`),
      pin.sourceSha256,
      "whisper.cpp source"
    );
    const src = path.join(cache, `whisper.cpp-${version}`);
    if (!existsSync(path.join(src, "CMakeLists.txt")))
      execFileSync("tar", ["-xzf", tarball, "-C", cache], { stdio: "inherit" });
    const configure = whisperCmakeArgs(process.platform, process.arch);
    const build = path.join(src, whisperBuildDirName(process.platform, process.arch, configure));
    const built = [path.join(build, "bin", exe), path.join(build, "bin", "Release", exe)].find(
      (p) => existsSync(p)
    );
    let binary = built;
    if (!binary) {
      log(`[whisper] building whisper-cli ${pin.version} (static, portable) in ${build}`);
      execFileSync("cmake", ["-B", build, "-S", src, ...configure], { stdio: "inherit" });
      execFileSync(
        "cmake",
        ["--build", build, "--config", "Release", "--target", "whisper-cli", "-j"],
        { stdio: "inherit" }
      );
      binary = [path.join(build, "bin", exe), path.join(build, "bin", "Release", exe)].find((p) =>
        existsSync(p)
      );
      if (!binary) throw new Error("whisper-cli was not produced by the build");
    }
    const stagedBinary = path.join(toolsBin, exe);
    copyFileSync(binary, stagedBinary);
    await chmod(stagedBinary, 0o755);

    const { repo, revision, file, sha256: modelDigest } = pin.model;
    const model = await verified(
      `https://huggingface.co/${repo}/resolve/${revision}/${file}`,
      path.join(cache, "model", file),
      modelDigest,
      "whisper model"
    );
    const modelDir = path.join(runtimeDest, "models", "whisper");
    mkdirSync(modelDir, { recursive: true });
    const stagedModel = path.join(modelDir, file);
    copyFileSync(model, stagedModel);
    log(`[whisper] staged whisper-cli ${pin.version} + ${file}`);
    return {
      staged: true,
      binary: stagedBinary,
      // Built on this host, so not pinned: the digest ties the bundle to what was staged.
      sha256: await sha256(stagedBinary),
      version: pin.version,
      model: stagedModel,
      modelSha256: modelDigest
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
    if (strict || /digest mismatch/.test(reason))
      throw new Error(`whisper staging failed: ${reason}`);
    log(
      `[whisper] WARNING: not staged (${reason}) — transcription falls back to the platform helper or reports unavailable`
    );
    return { staged: false, reason };
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const value = (flag) => {
    const at = args.indexOf(flag);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const toolsBin = value("--tools");
  const runtimeDest = value("--runtime");
  if (!toolsBin || !runtimeDest) {
    console.error("usage: stage-whisper.mjs --tools <dir> --runtime <dir> [--strict]");
    process.exit(1);
  }
  stageWhisper({
    root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."),
    toolsBin: path.resolve(toolsBin),
    runtimeDest: path.resolve(runtimeDest),
    strict: args.includes("--strict")
  }).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
