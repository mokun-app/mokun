#!/usr/bin/env node
/**
 * Stage the pinned standalone Node for one target: download the release
 * archive from nodejs.org, check it against the sha256 committed in the node
 * block of scripts/bundle-dep-pin.json and extract only the node executable.
 * The Mac bundler and the Tauri sidecar ship this binary and install native
 * addons with it, so every app runs the one Node the pin names — never the
 * build host's. Bump the pin with `node scripts/update-node-pin.mjs <version>`.
 *
 *   node scripts/stage-node.mjs <out> [--target <triple>]
 */
import { chmodSync, copyFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BUNDLE_PATHS } from "./lib/bundle-dep-registry.mjs";
import { targetTriple } from "./stage-backend-bundle.mjs";
import { extractMember } from "./stage-ffmpeg.mjs";
import { downloadVerified } from "./stage-python-runtime.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The pinned archive for `target`; throws when the pin does not cover it. */
export function resolveNodeAsset(nodePin, target) {
  const entry = nodePin?.targets?.[target];
  if (!entry) {
    throw new Error(
      `${BUNDLE_PATHS.pin} pins no Node archive for ${target} — run: node scripts/update-node-pin.mjs ${nodePin?.version ?? "<version>"}`
    );
  }
  return entry;
}

export async function stageNode({
  root = ROOT,
  out,
  target = targetTriple(process.platform, process.arch),
  cacheDir = process.env.MOKUN_NODE_CACHE || path.join(root, ".cache", "node"),
  fetchImpl = fetch,
  log = console.error
}) {
  const nodePin = JSON.parse(readFileSync(path.join(root, BUNDLE_PATHS.pin), "utf8")).node;
  const entry = resolveNodeAsset(nodePin, target);
  mkdirSync(cacheDir, { recursive: true });
  const archive = path.join(cacheDir, entry.asset);
  const url = `https://nodejs.org/dist/${nodePin.version}/${entry.asset}`;
  if (await downloadVerified(url, entry.sha256, archive, fetchImpl)) {
    log(`[node] archive verified: ${entry.asset}`);
  }
  const scratch = `${out}.extract`;
  rmSync(scratch, { recursive: true, force: true });
  try {
    const extracted = extractMember(archive, entry.binaryPath, scratch);
    mkdirSync(path.dirname(out), { recursive: true });
    rmSync(out, { force: true });
    copyFileSync(extracted, out);
    chmodSync(out, 0o755);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  log(`[node] staged ${nodePin.version} for ${target} at ${out}`);
  return { version: nodePin.version, binary: out };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const targetIndex = args.indexOf("--target");
  const target = targetIndex >= 0 ? args[targetIndex + 1] : undefined;
  const out = args.find(
    (arg, i) => !arg.startsWith("--") && (targetIndex < 0 || i !== targetIndex + 1)
  );
  if (!out || (targetIndex >= 0 && !target)) {
    console.error("usage: node scripts/stage-node.mjs <out> [--target <triple>]");
    process.exit(2);
  }
  try {
    await stageNode({ out: path.resolve(out), ...(target ? { target } : {}) });
  } catch (error) {
    console.error(`[node] staging failed: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
}
