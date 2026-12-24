/**
 * Stage the pinned ffmpeg executable for the design video export (MP4 /
 * H.264) on Linux and Windows — the one owner for the Tauri sidecar
 * (`prepare-backend-sidecar.mjs`). macOS ships no ffmpeg: it encodes MP4
 * through AVFoundation in the platform helper.
 *
 *   <dest>/ffmpeg[.exe]   the unmodified static LGPL build (BtbN/FFmpeg-Builds)
 *   <dest>/LICENSE.txt    the license text from the same archive
 *   <dest>/NOTICE.txt     version, upstream release and the LGPL source pointers
 *
 * Pin: `scripts/ffmpeg-pin.json` (archive + extracted binary + license sha256
 * per target; rewrite it with `scripts/update-ffmpeg-pin.mjs <tag>`). A digest
 * mismatch always fails; a download failure fails in strict (release) mode and
 * warns otherwise — the runtime then reports MP4 as unavailable unless an
 * ffmpeg is on PATH. Only the executable is staged (no ffprobe/ffplay/docs);
 * Mokun spawns it as a separate process and never links it. Archives are
 * target-independent downloads, so any host can stage any target.
 *
 * The runtime resolves `$MOKUN_RESOURCES/ffmpeg/ffmpeg[.exe]`
 * (`packages/runtime/src/tools/artifact/artifact-video-encode.ts`).
 *
 * CLI: node scripts/stage-ffmpeg.mjs [--dest <dir>] [--target <triple>] [--strict]
 */

import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { targetTriple } from "./stage-backend-bundle.mjs";
import { downloadVerified, sha256File, tarExecutable } from "./stage-python-runtime.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const FFMPEG_PIN = path.join("scripts", "ffmpeg-pin.json");

/** Targets that ship ffmpeg: every Linux and Windows triple (macOS uses AVFoundation). */
export function shipsFfmpeg(target) {
  return target.endsWith("-unknown-linux-gnu") || target.endsWith("-pc-windows-msvc");
}

export function ffmpegExecutableName(target) {
  return target.endsWith("-pc-windows-msvc") ? "ffmpeg.exe" : "ffmpeg";
}

const HEX64 = /^[0-9a-f]{64}$/;

/** The pinned asset of a target; throws for an unpinned or incomplete target. */
export function resolveFfmpegAsset(pin, target) {
  const entry = pin.targets?.[target];
  if (!entry) throw new Error(`${FFMPEG_PIN} has no asset for target ${target}`);
  for (const field of ["asset", "binaryPath", "licensePath"]) {
    if (typeof entry[field] !== "string" || entry[field].length === 0) {
      throw new Error(`${FFMPEG_PIN} ${target}: missing ${field}`);
    }
  }
  for (const field of ["sha256", "binarySha256", "licenseSha256"]) {
    if (!HEX64.test(entry[field] ?? "")) {
      throw new Error(`${FFMPEG_PIN} ${target}: ${field} is not a sha256`);
    }
  }
  return entry;
}

export function ffmpegAssetUrl(pin, entry) {
  return (
    `https://github.com/${pin.repo}/releases/download/` +
    `${encodeURIComponent(pin.tag)}/${encodeURIComponent(entry.asset)}`
  );
}

/** BtbN keeps month-end builds two years and dailies 14 days — a vanished tag means a stale pin. */
export function staleTagHint(pin) {
  return (
    `the pinned release ${pin.repo}@${pin.tag} may be gone (BtbN keeps the last build of each ` +
    "month for two years and daily builds for 14 days): bump the pin with " +
    "`node scripts/update-ffmpeg-pin.mjs <autobuild-tag>` (prefer a month-end tag)"
  );
}

/** Unpack `members` of an archive (all of it when none are named) into `outDir`. */
export function extractArchive(archive, outDir, members = []) {
  mkdirSync(outDir, { recursive: true });
  if (archive.endsWith(".zip") && process.platform === "linux") {
    // GNU tar cannot read zip; bsdtar (libarchive) or unzip can.
    let tool = null;
    for (const candidate of ["bsdtar", "unzip"]) {
      try {
        execFileSync(candidate, candidate === "unzip" ? ["-v"] : ["--version"], {
          stdio: "ignore"
        });
        tool = candidate;
        break;
      } catch {
        // not installed — try the next one
      }
    }
    if (!tool) throw new Error("staging a Windows archive on Linux needs bsdtar or unzip");
    execFileSync(
      tool,
      tool === "unzip"
        ? ["-q", "-o", archive, ...members, "-d", outDir]
        : ["-xf", archive, "-C", outDir, ...members],
      { stdio: "inherit" }
    );
    return;
  }
  // bsdtar (macOS, Windows System32) reads .zip and both tarballs; GNU tar the tarballs.
  const flags = archive.endsWith(".zip") ? "-xf" : archive.endsWith(".tar.gz") ? "-xzf" : "-xJf";
  execFileSync(tarExecutable(), [flags, archive, "-C", outDir, ...members], { stdio: "inherit" });
}

/** Pull one archive member into `outDir` (keeps its relative path); returns its path. */
export function extractMember(archive, member, outDir) {
  extractArchive(archive, outDir, [member]);
  const extracted = path.join(outDir, member);
  if (!existsSync(extracted)) throw new Error(`${member} is not in ${path.basename(archive)}`);
  return extracted;
}

/** NOTICE.txt shipped next to the executable: what it is, where the source is. */
export function ffmpegNotice(pin, target) {
  const entry = resolveFfmpegAsset(pin, target);
  const release = `https://github.com/${pin.repo}/releases/tag/${pin.tag}`;
  return [
    `FFmpeg ${pin.ffmpegVersion} — ${ffmpegExecutableName(target)} in this folder`,
    "",
    "Mokun runs this unmodified FFmpeg executable as a separate program to encode",
    "MP4 (H.264) video exports. Mokun does not link to FFmpeg or its libraries.",
    "",
    `License: ${pin.license}. This is an LGPL build: it contains no GPL-only`,
    "components (no libx264/libx265). The license text is in LICENSE.txt.",
    "",
    `Binary: ${pin.repo} release ${pin.tag}, asset ${entry.asset}`,
    `  (sha256 ${entry.sha256})`,
    `  ${release}`,
    "",
    "Source code:",
    `  FFmpeg ${pin.ffmpegVersion}: ${pin.ffmpegSource.repo}, commit ${pin.ffmpegSource.commit}`,
    `    (mirror ${pin.ffmpegSource.mirror}/tree/${pin.ffmpegSource.commit}; project ${pin.ffmpegSource.home})`,
    `  Build scripts, configure flags and the pinned source revision of every library`,
    `  statically linked into this executable: https://github.com/${pin.repo}/tree/${pin.buildScriptsCommit}`,
    "",
    `H.264 encoding uses Cisco's OpenH264 (${pin.openh264.license}, ${pin.openh264.repo}`,
    `commit ${pin.openh264.commit}), compiled from source into this build. It is not`,
    "Cisco's prebuilt OpenH264 binary, so Cisco's coverage of the H.264 (MPEG LA AVC)",
    "patent royalties for that binary does not extend to it.",
    ""
  ].join("\n");
}

function isDigestFailure(message) {
  return /sha256 mismatch|digest mismatch/.test(message);
}

/**
 * Stage ffmpeg for `target` into `dest` (replaced). `dest` always exists
 * afterwards (empty when nothing was staged) so the Tauri resource mapping
 * resolves on every host.
 * @returns {Promise<{ staged: boolean, binary?: string, bytes?: number, sha256?: string,
 *   version?: string, tag?: string, reason?: string }>}
 */
export async function stageFfmpeg({
  root = ROOT,
  dest,
  target = targetTriple(process.platform, process.arch),
  strict = false,
  cacheDir = process.env.MOKUN_FFMPEG_CACHE || path.join(root, ".cache", "ffmpeg"),
  fetchImpl = fetch,
  log = console.error
}) {
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  if (!shipsFfmpeg(target)) {
    log(`[ffmpeg] ${target}: not staged (macOS encodes MP4 through AVFoundation)`);
    return { staged: false, reason: "macOS encodes MP4 through AVFoundation" };
  }
  const pin = JSON.parse(await readFile(path.join(root, FFMPEG_PIN), "utf8"));
  const entry = resolveFfmpegAsset(pin, target);
  const archive = path.join(cacheDir, entry.asset);
  try {
    mkdirSync(cacheDir, { recursive: true });
    try {
      if (await downloadVerified(ffmpegAssetUrl(pin, entry), entry.sha256, archive, fetchImpl)) {
        log(`[ffmpeg] archive verified: ${entry.asset}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/HTTP 404/.test(message)) throw new Error(`${message} — ${staleTagHint(pin)}`);
      throw error;
    }

    const scratch = `${dest}.extract`;
    rmSync(scratch, { recursive: true, force: true });
    try {
      const executable = path.join(dest, ffmpegExecutableName(target));
      for (const [member, digest, out] of [
        [entry.binaryPath, entry.binarySha256, executable],
        [entry.licensePath, entry.licenseSha256, path.join(dest, "LICENSE.txt")]
      ]) {
        const extracted = extractMember(archive, member, scratch);
        const got = await sha256File(extracted);
        if (got !== digest) {
          throw new Error(`sha256 mismatch for ${member}: got ${got}, want ${digest}`);
        }
        copyFileSync(extracted, out);
      }
      chmodSync(executable, 0o755);
      writeFileSync(path.join(dest, "NOTICE.txt"), ffmpegNotice(pin, target));
      const bytes = (await readFile(executable)).byteLength;
      log(`[ffmpeg] staged ${pin.ffmpegVersion} for ${target} (${bytes} bytes) at ${dest}`);
      return {
        staged: true,
        binary: executable,
        bytes,
        sha256: entry.binarySha256,
        version: pin.ffmpegVersion,
        tag: pin.tag
      };
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
    rmSync(dest, { recursive: true, force: true });
    mkdirSync(dest, { recursive: true });
    if (strict || isDigestFailure(reason)) throw new Error(`ffmpeg staging failed: ${reason}`);
    log(`[ffmpeg] WARNING: not staged (${reason}) — MP4 export then needs an ffmpeg on PATH`);
    return { staged: false, reason };
  }
}

function argValue(args, flag) {
  const inline = args.find((arg) => arg.startsWith(`${flag}=`));
  if (inline) return inline.slice(flag.length + 1);
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const dest = path.resolve(
    argValue(args, "--dest") ?? path.join(ROOT, "apps/tauri-gui/src-tauri/resources/ffmpeg")
  );
  const target = argValue(args, "--target");
  try {
    await stageFfmpeg({ dest, strict: args.includes("--strict"), ...(target ? { target } : {}) });
  } catch (error) {
    console.error(`[ffmpeg] ✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
