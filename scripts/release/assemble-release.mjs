#!/usr/bin/env node
/**
 * Collects the files of one release from the folders `actions/download-artifact`
 * leaves (one per build job) into a single flat folder and writes its
 * SHA256SUMS. It refuses a release that lacks a download the owner promised,
 * two files of one name with different bytes (the content-addressed Windows
 * packs of both architectures may repeat; nothing else may), and any file
 * GitHub would not take as a release asset.
 *
 *   node scripts/release/assemble-release.mjs --in <downloaded> --out <flat> --version 1.2.0
 */
import { createHash } from "node:crypto";
import {
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readSync,
  readdirSync,
  statSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

export const CHECKSUM_FILE = "SHA256SUMS";

/** GitHub refuses a release asset of 2 GiB or more. */
export const RELEASE_ASSET_LIMIT = 2 ** 31;

/** What every release carries, as `[description, pattern]`; `version` is the Mokun release. */
export function requiredAssets(version) {
  const v = version.replaceAll(".", "\\.");
  return [
    ["macOS disk image", new RegExp(`^Mokun-${v}\\.dmg$`)],
    ["Sparkle appcast", /^appcast\.xml$/],
    ["Windows x64 installer", new RegExp(`^Mokun-Setup-${v}-x64\\.exe$`)],
    ["Windows arm64 installer", new RegExp(`^Mokun-Setup-${v}-arm64\\.exe$`)],
    ["Windows x64 update feed", /^latest-x86_64-pc-windows-msvc\.json$/],
    ["Windows arm64 update feed", /^latest-aarch64-pc-windows-msvc\.json$/],
    ["Linux amd64 .deb", /^.+(amd64|x86_64).*\.deb$/],
    ["Linux arm64 .deb", /^.+(arm64|aarch64).*\.deb$/],
    ["Linux x86_64 .rpm", /^.+(amd64|x86_64).*\.rpm$/],
    ["Linux aarch64 .rpm", /^.+(arm64|aarch64).*\.rpm$/],
    ["browser extension", /^mokun-browser-extension-.+\.zip$/],
    ["LGPL source archive", new RegExp(`^third-party-sources-${v}\\.tar\\.gz$`)]
  ];
}

/** Hashed in chunks: a whole-file read stops at 2 GiB, and installers come close to that. */
function sha256(file) {
  const hash = createHash("sha256");
  const chunk = Buffer.allocUnsafe(1 << 20);
  const fd = openSync(file, "r");
  try {
    for (let n; (n = readSync(fd, chunk, 0, chunk.length, null)) > 0; )
      hash.update(chunk.subarray(0, n));
  } finally {
    closeSync(fd);
  }
  return hash.digest("hex");
}

function* filesUnder(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* filesUnder(full);
    else if (entry.isFile()) yield full;
  }
}

/**
 * @param {{ input: string, out: string, version: string, assetLimit?: number }} options
 * @returns {{ files: string[], checksums: string }}
 */
export function assembleRelease({ input, out, version, assetLimit = RELEASE_ASSET_LIMIT }) {
  mkdirSync(out, { recursive: true });
  /** @type {Map<string, string>} name → sha256 */
  const seen = new Map();
  for (const source of [...filesUnder(input)].sort()) {
    const name = path.basename(source);
    if (name === CHECKSUM_FILE)
      throw new Error(`${source}: a build job wrote its own ${CHECKSUM_FILE}`);
    const { size } = statSync(source);
    if (size >= assetLimit) {
      throw new Error(
        `${name} is ${size} bytes; GitHub takes release assets under ${assetLimit} bytes`
      );
    }
    const digest = sha256(source);
    const earlier = seen.get(name);
    if (earlier === undefined) {
      copyFileSync(source, path.join(out, name));
      seen.set(name, digest);
    } else if (earlier !== digest) {
      throw new Error(`${name} is built twice with different bytes (second copy: ${source})`);
    }
  }
  const names = [...seen.keys()].sort();
  const missing = requiredAssets(version).filter(
    ([, pattern]) => !names.some((n) => pattern.test(n))
  );
  if (missing.length > 0) {
    throw new Error(`release is missing: ${missing.map(([what]) => what).join(", ")}`);
  }
  const checksums = names.map((name) => `${seen.get(name)}  ${name}`).join("\n") + "\n";
  writeFileSync(path.join(out, CHECKSUM_FILE), checksums);
  return { files: [...names, CHECKSUM_FILE], checksums };
}

function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: { in: { type: "string" }, out: { type: "string" }, version: { type: "string" } }
  });
  if (!values.in || !values.out || !values.version) {
    throw new Error("usage: assemble-release.mjs --in <dir> --out <dir> --version <x.y.z>");
  }
  if (!existsSync(values.in) || !statSync(values.in).isDirectory()) {
    throw new Error(`${values.in} is not a folder`);
  }
  const { files } = assembleRelease({ input: values.in, out: values.out, version: values.version });
  console.log(`${files.length} release files in ${values.out}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`assemble-release: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
