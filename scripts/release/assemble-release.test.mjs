import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import { assembleRelease, requiredAssets } from "./assemble-release.mjs";

const VERSION = "1.2.0";
const COMPLETE = {
  "mac/Mokun-1.2.0.dmg": "dmg",
  "mac/appcast.xml": "<rss/>",
  "win-x64/Mokun-Setup-1.2.0-x64.exe": "setup x64",
  "win-arm64/Mokun-Setup-1.2.0-arm64.exe": "setup arm64",
  "feed-x64/latest-x86_64-pc-windows-msvc.json": "{}",
  "feed-x64/aaaa.tar.zst": "shared pack",
  "feed-arm64/latest-aarch64-pc-windows-msvc.json": "{}",
  "feed-arm64/aaaa.tar.zst": "shared pack",
  "deb-amd64/Mokun_1.2.0_amd64.deb": "deb",
  "deb-arm64/Mokun_1.2.0_arm64.deb": "deb arm",
  "rpm-amd64/Mokun-1.2.0-1.x86_64.rpm": "rpm",
  "rpm-arm64/Mokun-1.2.0-1.aarch64.rpm": "rpm arm",
  "ext/mokun-browser-extension-0.3.1.zip": "zip",
  "src/third-party-sources-1.2.0.tar.gz": "sources"
};

function downloaded(files) {
  const dir = makeTempDirSync("assemble-in-");
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

describe("assembleRelease", () => {
  it("flattens the artifacts, repeats a content-addressed pack once and sums everything", () => {
    const out = makeTempDirSync("assemble-out-");
    const { files, checksums } = assembleRelease({
      input: downloaded(COMPLETE),
      out,
      version: VERSION
    });
    expect(readdirSync(out)).toHaveLength(14);
    expect(files).toContain("SHA256SUMS");
    expect(files.filter((n) => n === "aaaa.tar.zst")).toHaveLength(1);
    const lines = readFileSync(path.join(out, "SHA256SUMS"), "utf8").trim().split("\n");
    expect(lines).toHaveLength(13);
    expect(lines.some((l) => /^[0-9a-f]{64} {2}Mokun-1\.2\.0\.dmg$/.test(l))).toBe(true);
    expect(checksums.endsWith("\n")).toBe(true);
  });

  it("names what is missing", () => {
    const { "mac/appcast.xml": _a, "rpm-arm64/Mokun-1.2.0-1.aarch64.rpm": _r, ...rest } = COMPLETE;
    expect(() =>
      assembleRelease({ input: downloaded(rest), out: makeTempDirSync("o-"), version: VERSION })
    ).toThrow(/Sparkle appcast, Linux aarch64 \.rpm/);
  });

  it("refuses a download of another version", () => {
    expect(() =>
      assembleRelease({ input: downloaded(COMPLETE), out: makeTempDirSync("o-"), version: "1.3.0" })
    ).toThrow(/macOS disk image/);
  });

  it("refuses one name with two different contents", () => {
    const files = { ...COMPLETE, "feed-arm64/aaaa.tar.zst": "another pack" };
    expect(() =>
      assembleRelease({ input: downloaded(files), out: makeTempDirSync("o-"), version: VERSION })
    ).toThrow(/aaaa.tar.zst is built twice/);
  });

  it("refuses a file GitHub would not take as a release asset, naming it", () => {
    const files = { ...COMPLETE, "deb-amd64/Mokun_1.2.0_amd64.deb": "x".repeat(64) };
    expect(() =>
      assembleRelease({
        input: downloaded(files),
        out: makeTempDirSync("o-"),
        version: VERSION,
        assetLimit: 64
      })
    ).toThrow(/Mokun_1\.2\.0_amd64\.deb is 64 bytes/);
  });

  it("matches only the dotted version", () => {
    expect(requiredAssets("1.2.0")[0][1].test("Mokun-1x2y0.dmg")).toBe(false);
  });
});
