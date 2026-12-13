import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import {
  ffmpegExecutableName,
  ffmpegNotice,
  resolveFfmpegAsset,
  shipsFfmpeg,
  stageFfmpeg
} from "./stage-ffmpeg.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const PIN = JSON.parse(readFileSync(path.join(ROOT, "scripts", "ffmpeg-pin.json"), "utf8"));
const SHIPPING = [
  "x86_64-unknown-linux-gnu",
  "aarch64-unknown-linux-gnu",
  "x86_64-pc-windows-msvc",
  "aarch64-pc-windows-msvc"
];
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const quiet = () => undefined;

describe("ffmpeg pin", () => {
  it("pins a dated BtbN release of one LGPL line", () => {
    expect(PIN.repo).toBe("BtbN/FFmpeg-Builds");
    expect(PIN.tag).toMatch(/^autobuild-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}$/);
    expect(PIN.variant).toBe("lgpl");
    expect(PIN.buildScriptsCommit).toMatch(/^[0-9a-f]{40}$/);
    expect(PIN.ffmpegSource.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(PIN.openh264.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(PIN.ffmpegVersion.startsWith(`n${PIN.line}.`)).toBe(true);
  });

  it.each(SHIPPING)("pins archive, executable and license digests for %s", (target) => {
    const entry = resolveFfmpegAsset(PIN, target);
    expect(entry.asset).toContain(`-${entry.btbnTarget}-lgpl-${PIN.line}.`);
    expect(entry.asset).toContain(PIN.ffmpegVersion);
    expect(entry.binaryPath.endsWith(`/bin/${ffmpegExecutableName(target)}`)).toBe(true);
    expect(entry.licensePath.endsWith("/LICENSE.txt")).toBe(true);
  });

  it("ships the x64 build on Windows ARM (the winarm64 build crashes at startup)", () => {
    const arm = resolveFfmpegAsset(PIN, "aarch64-pc-windows-msvc");
    expect(arm).toEqual(resolveFfmpegAsset(PIN, "x86_64-pc-windows-msvc"));
    expect(arm.btbnTarget).toBe("win64");
    expect(arm.asset).not.toContain("winarm64");
  });

  it("fails loudly for an unpinned or malformed target", () => {
    expect(() => resolveFfmpegAsset(PIN, "riscv64-unknown-linux-gnu")).toThrow(/no asset/);
    const broken = {
      targets: { t: { ...PIN.targets["x86_64-unknown-linux-gnu"], binarySha256: "nope" } }
    };
    expect(() => resolveFfmpegAsset(broken, "t")).toThrow(/binarySha256/);
  });

  it("ships only on Linux and Windows", () => {
    expect(SHIPPING.every(shipsFfmpeg)).toBe(true);
    expect(shipsFfmpeg("aarch64-apple-darwin")).toBe(false);
    expect(ffmpegExecutableName("x86_64-pc-windows-msvc")).toBe("ffmpeg.exe");
    expect(ffmpegExecutableName("aarch64-unknown-linux-gnu")).toBe("ffmpeg");
  });

  it("names the release, the source commits and OpenH264 in the NOTICE", () => {
    const notice = ffmpegNotice(PIN, "x86_64-pc-windows-msvc");
    expect(notice).toContain(PIN.tag);
    expect(notice).toContain(PIN.ffmpegSource.commit);
    expect(notice).toContain(`tree/${PIN.buildScriptsCommit}`);
    expect(notice).toContain(PIN.openh264.commit);
    expect(notice).toContain("ffmpeg.exe");
  });
});

/** A temp repo root with a one-target pin over a local .tar.xz in the stager cache. */
function fixture({ binaryDigest } = {}) {
  const root = makeTempDirSync("mokun-ffmpeg-stage-");
  const target = "x86_64-unknown-linux-gnu";
  const folder = "ffmpeg-n0.0-linux64-lgpl-0.0";
  const src = path.join(root, "src");
  mkdirSync(path.join(src, folder, "bin"), { recursive: true });
  writeFileSync(path.join(src, folder, "bin", "ffmpeg"), "\x7fELF fake ffmpeg");
  writeFileSync(path.join(src, folder, "bin", "ffprobe"), "not shipped");
  writeFileSync(path.join(src, folder, "LICENSE.txt"), "LGPL text");
  const cacheDir = path.join(root, "cache");
  mkdirSync(cacheDir);
  const asset = `${folder}.tar.xz`;
  execFileSync("tar", ["-cJf", path.join(cacheDir, asset), "-C", src, folder]);
  const pin = {
    ...PIN,
    targets: {
      [target]: {
        btbnTarget: "linux64",
        asset,
        sha256: sha256(readFileSync(path.join(cacheDir, asset))),
        binaryPath: `${folder}/bin/ffmpeg`,
        binarySha256: binaryDigest ?? sha256("\x7fELF fake ffmpeg"),
        licensePath: `${folder}/LICENSE.txt`,
        licenseSha256: sha256("LGPL text")
      }
    }
  };
  mkdirSync(path.join(root, "scripts"));
  writeFileSync(path.join(root, "scripts", "ffmpeg-pin.json"), JSON.stringify(pin));
  return { root, target, cacheDir, dest: path.join(root, "out", "ffmpeg") };
}

describe("stageFfmpeg", () => {
  it("extracts only the executable, its license and a NOTICE", async () => {
    const { root, target, cacheDir, dest } = fixture();
    const fetchImpl = () => {
      throw new Error("no network in tests");
    };
    const result = await stageFfmpeg({ root, dest, target, cacheDir, fetchImpl, log: quiet });
    expect(result).toMatchObject({ staged: true, bytes: 16 });
    expect(readdirSync(dest).sort()).toEqual(["LICENSE.txt", "NOTICE.txt", "ffmpeg"]);
    expect(statSync(path.join(dest, "ffmpeg")).mode & 0o111).not.toBe(0);
  });

  it("always fails on an executable digest mismatch, strict or not", async () => {
    const { root, target, cacheDir, dest } = fixture({ binaryDigest: "0".repeat(64) });
    await expect(
      stageFfmpeg({ root, dest, target, cacheDir, strict: false, log: quiet })
    ).rejects.toThrow(/sha256 mismatch/);
    expect(readdirSync(dest)).toEqual([]);
  });

  it("always fails on an archive digest mismatch", async () => {
    const { root, target, dest } = fixture();
    const fetchImpl = async () => new Response("tampered");
    await expect(
      stageFfmpeg({
        root,
        dest,
        target,
        cacheDir: path.join(root, "empty-cache"),
        fetchImpl,
        log: quiet
      })
    ).rejects.toThrow(/sha256 mismatch/);
  });

  it("warns on a download failure in dev and fails in strict mode", async () => {
    const { root, target, dest } = fixture();
    const offline = async () => {
      throw new Error("getaddrinfo ENOTFOUND github.com");
    };
    const cacheDir = path.join(root, "empty-cache");
    const warnings = [];
    const dev = await stageFfmpeg({
      root,
      dest,
      target,
      cacheDir,
      fetchImpl: offline,
      log: (line) => warnings.push(line)
    });
    expect(dev).toMatchObject({ staged: false });
    expect(warnings.join("\n")).toMatch(/WARNING: not staged/);
    expect(existsSync(dest)).toBe(true);
    await expect(
      stageFfmpeg({ root, dest, target, cacheDir, strict: true, fetchImpl: offline, log: quiet })
    ).rejects.toThrow(/ENOTFOUND/);
  });

  it("says how to bump the pin when the release is gone", async () => {
    const { root, target, dest } = fixture();
    const gone = async () => new Response("", { status: 404 });
    await expect(
      stageFfmpeg({
        root,
        dest,
        target,
        cacheDir: path.join(root, "empty-cache"),
        strict: true,
        fetchImpl: gone,
        log: quiet
      })
    ).rejects.toThrow(/update-ffmpeg-pin\.mjs/);
  });

  it("stages nothing for macOS but leaves the resource folder in place", async () => {
    const { root, dest } = fixture();
    const result = await stageFfmpeg({ root, dest, target: "aarch64-apple-darwin", log: quiet });
    expect(result.staged).toBe(false);
    expect(readdirSync(dest)).toEqual([]);
  });
});
