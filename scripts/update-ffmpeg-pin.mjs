/**
 * Rewrite `scripts/ffmpeg-pin.json` from a BtbN/FFmpeg-Builds release tag:
 * picks the static LGPL asset of the pinned release line for every target,
 * records the archive digest (GitHub's asset digest, re-checked on download),
 * extracts the ffmpeg executable and LICENSE.txt to record their digests, and
 * resolves the source pointers the NOTICE names (FFmpeg commit, build-scripts
 * commit, OpenH264 commit). Prefer a month-end tag: BtbN keeps those two
 * years, daily builds only 14 days. Review the diff like any dependency bump.
 *
 * CLI: node scripts/update-ffmpeg-pin.mjs <autobuild-tag>   (GITHUB_TOKEN optional)
 */

import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { FFMPEG_PIN, extractMember, ffmpegExecutableName } from "./stage-ffmpeg.mjs";
import { downloadVerified, sha256File } from "./stage-python-runtime.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pinPath = path.join(root, FFMPEG_PIN);
const pin = JSON.parse(readFileSync(pinPath, "utf8"));
const tag = process.argv[2];
if (!tag) {
  console.error("usage: update-ffmpeg-pin.mjs <autobuild-tag>");
  process.exit(1);
}

const headers = {
  accept: "application/vnd.github+json",
  ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {})
};
async function github(route) {
  const response = await fetch(`https://api.github.com/${route}`, { headers });
  if (!response.ok) throw new Error(`GitHub ${route}: HTTP ${response.status}`);
  return response.json();
}

const release = await github(`repos/${pin.repo}/releases/tags/${encodeURIComponent(tag)}`);
const buildScriptsCommit = (await github(`repos/${pin.repo}/commits/${encodeURIComponent(tag)}`))
  .sha;
const cacheDir = path.join(root, ".cache", "ffmpeg");
const line = pin.line;
let ffmpegVersion = null;
const targets = {};
// Windows on ARM runs the x64 build under emulation: the BtbN winarm64 build crashes at startup.
const BTBN_TARGET_OVERRIDE = { "aarch64-pc-windows-msvc": "win64" };
for (const [target, previous] of Object.entries(pin.targets)) {
  const btbnTarget = BTBN_TARGET_OVERRIDE[target] ?? previous.btbnTarget;
  const pattern = new RegExp(
    `^ffmpeg-(n${line.replace(".", "\\.")}[^/]*)-${btbnTarget}-lgpl-${line.replace(".", "\\.")}\\.(tar\\.xz|zip)$`
  );
  const asset = release.assets.find((candidate) => pattern.test(candidate.name));
  if (!asset) throw new Error(`${tag}: no ${btbnTarget} LGPL ${line} asset`);
  const version = pattern.exec(asset.name)[1];
  if (ffmpegVersion && version !== ffmpegVersion) {
    throw new Error(
      `${tag}: targets carry different FFmpeg versions (${ffmpegVersion}, ${version})`
    );
  }
  ffmpegVersion = version;
  const sha256 = String(asset.digest ?? "").replace(/^sha256:/, "");
  if (!/^[0-9a-f]{64}$/.test(sha256))
    throw new Error(`${asset.name}: GitHub lists no sha256 digest`);
  const archive = path.join(cacheDir, asset.name);
  await downloadVerified(asset.browser_download_url, sha256, archive);
  const folder = asset.name.replace(/\.(tar\.xz|zip)$/, "");
  const binaryPath = `${folder}/bin/${ffmpegExecutableName(target)}`;
  const licensePath = `${folder}/LICENSE.txt`;
  const scratch = path.join(cacheDir, `.update-${process.pid}`);
  try {
    const binarySha256 = await sha256File(extractMember(archive, binaryPath, scratch));
    const licenseSha256 = await sha256File(extractMember(archive, licensePath, scratch));
    targets[target] = {
      btbnTarget,
      asset: asset.name,
      sha256,
      binaryPath,
      binarySha256,
      licensePath,
      licenseSha256
    };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  console.log(`[ffmpeg-pin] ${target}: ${asset.name}`);
}

const shortCommit = /-g([0-9a-f]{7,})$/.exec(ffmpegVersion)?.[1];
const ffmpegCommit = shortCommit
  ? (
      await github(
        `repos/${pin.ffmpegSource.mirror.replace("https://github.com/", "")}/commits/${shortCommit}`
      )
    ).sha
  : ffmpegVersion;
const openh264Script = await github(
  `repos/${pin.repo}/contents/scripts.d/50-openh264.sh?ref=${buildScriptsCommit}`
);
const openh264Commit = /SCRIPT_COMMIT="([0-9a-f]{40})"/.exec(
  Buffer.from(openh264Script.content, "base64").toString("utf8")
)?.[1];
if (!openh264Commit) throw new Error("50-openh264.sh names no SCRIPT_COMMIT");

pin.tag = tag;
pin.ffmpegVersion = ffmpegVersion;
pin.buildScriptsCommit = buildScriptsCommit;
pin.ffmpegSource = { ...pin.ffmpegSource, commit: ffmpegCommit };
pin.openh264 = { ...pin.openh264, commit: openh264Commit };
pin.targets = targets;
writeFileSync(pinPath, `${JSON.stringify(pin, null, 2)}\n`);
console.log(`[ffmpeg-pin] wrote ${FFMPEG_PIN} (${tag}, FFmpeg ${ffmpegVersion})`);
