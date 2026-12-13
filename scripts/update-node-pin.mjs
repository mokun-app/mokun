#!/usr/bin/env node
/**
 * Pin the one Node release that development, CI and the app bundles run:
 * read the release's SHASUMS256.txt from nodejs.org and write version +
 * per-target archive digests into the node block of scripts/bundle-dep-pin.json,
 * the same version into .nvmrc (CI's setup-node, nvm) and into the root
 * package.json devEngines.runtime (npm refuses another Node). The digests are
 * reviewed in the diff; scripts/stage-node.mjs refuses any archive that does
 * not match them.
 *
 *   node scripts/update-node-pin.mjs v26.12.1
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BUNDLE_PATHS, repoRoot } from "./lib/bundle-dep-registry.mjs";

/** Bundle target triple → nodejs.org archive name stem and archive type. */
const NODE_TARGETS = {
  "aarch64-apple-darwin": { platform: "darwin-arm64", ext: "tar.xz" },
  "x86_64-unknown-linux-gnu": { platform: "linux-x64", ext: "tar.xz" },
  "aarch64-unknown-linux-gnu": { platform: "linux-arm64", ext: "tar.xz" },
  "x86_64-pc-windows-msvc": { platform: "win-x64", ext: "zip" },
  "aarch64-pc-windows-msvc": { platform: "win-arm64", ext: "zip" }
};

/** The pin's node block for `version` from the text of its SHASUMS256.txt. */
export function nodePinFromShasums(version, shasums) {
  const digests = new Map();
  for (const line of shasums.split("\n")) {
    const [sha256, file] = line.trim().split(/\s+/);
    if (sha256 && file) digests.set(file, sha256);
  }
  /** @type {Record<string, { asset: string, sha256: string, binaryPath: string }>} */
  const targets = {};
  for (const [triple, { platform, ext }] of Object.entries(NODE_TARGETS)) {
    const stem = `node-${version}-${platform}`;
    const asset = `${stem}.${ext}`;
    const sha256 = digests.get(asset);
    if (!/^[0-9a-f]{64}$/.test(sha256 ?? "")) {
      throw new Error(`SHASUMS256.txt of ${version} lists no sha256 for ${asset}`);
    }
    const binaryPath = platform.startsWith("win-") ? `${stem}/node.exe` : `${stem}/bin/node`;
    targets[triple] = { asset, sha256, binaryPath };
  }
  return { version, targets };
}

/** package.json with devEngines.runtime pinned to `version`, placed after engines. */
export function withDevEnginesNode(pkg, version) {
  const runtime = {
    name: "node",
    version: version.replace(/^v/, ""),
    onFail: pkg.devEngines?.runtime?.onFail ?? "error"
  };
  const devEngines = { ...pkg.devEngines, runtime };
  if (pkg.devEngines) return { ...pkg, devEngines };
  const out = {};
  for (const [key, value] of Object.entries(pkg)) {
    out[key] = value;
    if (key === "engines") out.devEngines = devEngines;
  }
  return "devEngines" in out ? out : { ...out, devEngines };
}

async function main() {
  const version = process.argv[2];
  if (!/^v\d+\.\d+\.\d+$/.test(version ?? "")) {
    console.error("usage: node scripts/update-node-pin.mjs v<major>.<minor>.<patch>");
    process.exit(2);
  }
  const url = `https://nodejs.org/dist/${version}/SHASUMS256.txt`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  const node = nodePinFromShasums(version, await response.text());
  const root = repoRoot(import.meta.url);
  const pinPath = path.join(root, BUNDLE_PATHS.pin);
  const pin = JSON.parse(readFileSync(pinPath, "utf8"));
  writeFileSync(pinPath, `${JSON.stringify({ ...pin, node }, null, 2)}\n`);
  writeFileSync(path.join(root, ".nvmrc"), `${version.replace(/^v/, "")}\n`);
  const pkgPath = path.join(root, "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  writeFileSync(pkgPath, `${JSON.stringify(withDevEnginesNode(pkg, version), null, 2)}\n`);
  console.log(
    `Pinned Node ${version} for ${Object.keys(node.targets).length} targets, .nvmrc and devEngines`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
