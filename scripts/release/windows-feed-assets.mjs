#!/usr/bin/env node
/**
 * Turns the folder tree `mokun-pack release` writes (latest.json, <build>/manifest.json[.sig],
 * packs/<sha256>.tar.zst) into flat GitHub release assets, because a release has no folders:
 *
 *   latest-<target>.json              the pointer; one per target, since a manifest is for one target
 *   manifest-<target>-<build>.json    the signed manifest, and its detached `.sig`
 *   <sha256>.tar.zst                  the packs, content-addressed and so shared by every target
 *
 * The client (`app_update.rs`, `mokun_install::feed::pointer_file`) fetches all of them from
 * <feed>/<name>; the pointer is the only file that changes shape and it is unsigned: the
 * manifest's signature is what a client trusts, and the manifest is copied untouched.
 *
 *   node scripts/release/windows-feed-assets.mjs --feed <dir> --target <triple> --out <dir>
 */
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const TARGET = /^[a-z0-9_]+(-[a-z0-9_]+){2,3}$/;

/** The pointer's file name for a target: keep in step with `mokun_install::feed::pointer_file`. */
export function pointerFile(target) {
  return `latest-${target}.json`;
}

/**
 * @param {{ feed: string, target: string, out: string }} options
 * @returns {string[]} the asset names written to `out`
 */
export function flattenFeed({ feed, target, out }) {
  if (!TARGET.test(target)) throw new Error(`"${target}" is not a Rust target triple`);
  const pointer = JSON.parse(readFileSync(path.join(feed, "latest.json"), "utf8"));
  const build = String(pointer.build);
  if (!/^[1-9]\d*$/.test(build)) throw new Error(`latest.json has no build number`);
  mkdirSync(out, { recursive: true });
  const written = [];
  const put = (source, name) => {
    copyFileSync(source, path.join(out, name));
    written.push(name);
  };

  const manifestName = `manifest-${target}-${build}.json`;
  put(path.join(feed, pointer.manifest), manifestName);
  // An unsigned feed has no signature file, and clients refuse it: say so now.
  const signatureName = `${manifestName}.sig`;
  put(path.join(feed, pointer.signature), signatureName);

  const packs = readdirSync(path.join(feed, "packs")).filter((name) => name.endsWith(".tar.zst"));
  if (packs.length === 0) throw new Error(`${feed}/packs holds no pack`);
  for (const name of packs.sort()) put(path.join(feed, "packs", name), name);

  const flat = { ...pointer, manifest: manifestName, signature: signatureName };
  writeFileSync(path.join(out, pointerFile(target)), `${JSON.stringify(flat, null, 2)}\n`);
  written.push(pointerFile(target));
  return written;
}

function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      feed: { type: "string" },
      target: { type: "string" },
      out: { type: "string" }
    }
  });
  if (!values.feed || !values.target || !values.out) {
    throw new Error("usage: windows-feed-assets.mjs --feed <dir> --target <triple> --out <dir>");
  }
  const names = flattenFeed({ feed: values.feed, target: values.target, out: values.out });
  console.log(`${names.length} feed assets in ${values.out}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`windows-feed-assets: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
