#!/usr/bin/env node
/**
 * The one release version of Mokun: the root package.json `version`, copied
 * into every place a build reads it from (workspace manifests and lockfiles,
 * the Tauri config and crates, the Mac and Companion Xcode projects, the
 * runtime's own constant). The
 * browser extension is left out: it ships through its own store on its own
 * schedule.
 *
 * The version is `major.minor.patch` and nothing more: Apple refuses a
 * CFBundleShortVersionString with a pre-release suffix, so a beta is told
 * apart by its build number and channel, never by `-beta.1`.
 *
 *   node scripts/release/version.mjs                 print the version
 *   node scripts/release/version.mjs set 1.2.0       write it everywhere
 *   node scripts/release/version.mjs set minor       bump and write it everywhere
 *   node scripts/release/version.mjs check           exit 1 when a place disagrees
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const WORKSPACES = [
  "packages/core",
  "packages/runtime",
  "packages/host",
  "packages/codegraph",
  "apps/tauri-gui"
];
const OWN_PACKAGES = new Set([
  "@mokun/core",
  "@mokun/runtime",
  "@mokun/host",
  "@mokun/codegraph",
  "@mokun/tauri-gui"
]);
const OWN_CRATES = new Set(["mokun-tauri", "mokun-install", "mokun-pack", "mokun-setup"]);

/**
 * Every file that carries the release version, with how to read and write it.
 * @type {ReadonlyArray<{ file: string, kind: "package" | "npm-lock" | "json-text" | "cargo" | "cargo-lock" | "xcode" | "ts-const" }>}
 */
export const VERSION_SITES = [
  { file: "package.json", kind: "package" },
  ...WORKSPACES.map((dir) => ({
    file: `${dir}/package.json`,
    kind: /** @type {const} */ ("package")
  })),
  { file: "package-lock.json", kind: "npm-lock" },
  { file: "scripts/bundle-package-lock.json", kind: "npm-lock" },
  { file: "apps/tauri-gui/src-tauri/tauri.conf.json", kind: "json-text" },
  { file: "apps/tauri-gui/src-tauri/Cargo.toml", kind: "cargo" },
  { file: "apps/tauri-gui/src-tauri/Cargo.lock", kind: "cargo-lock" },
  { file: "apps/tauri-gui/installer/Cargo.toml", kind: "cargo" },
  { file: "apps/tauri-gui/installer/Cargo.lock", kind: "cargo-lock" },
  { file: "packages/swift-gui/Mokun.xcodeproj/project.pbxproj", kind: "xcode" },
  { file: "packages/ios-gui/MokunCompanion.xcodeproj/project.pbxproj", kind: "xcode" },
  { file: "packages/runtime/src/contracts/release-version.ts", kind: "ts-const" }
];

const RELEASE_VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** `[major, minor, patch]` of a release version; throws on anything else. */
export function parseReleaseVersion(version) {
  const match = RELEASE_VERSION.exec(version);
  if (!match) {
    throw new Error(`"${version}" is not a release version: use major.minor.patch, e.g. 1.2.0`);
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** The version `request` names: an explicit `x.y.z`, or `major` / `minor` / `patch` after `current`. */
export function nextVersion(current, request) {
  const [major, minor, patch] = parseReleaseVersion(current);
  if (request === "major") return `${major + 1}.0.0`;
  if (request === "minor") return `${major}.${minor + 1}.0`;
  if (request === "patch") return `${major}.${minor}.${patch + 1}`;
  const next = parseReleaseVersion(request);
  const order = next.map((part, i) => part - [major, minor, patch][i]).find((d) => d !== 0) ?? 0;
  if (order < 0) throw new Error(`${request} is lower than the current version ${current}`);
  return request;
}

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

function ownDependencies(deps, version) {
  if (!deps) return deps;
  const out = { ...deps };
  for (const name of Object.keys(out)) {
    if (OWN_PACKAGES.has(name) && !out[name].startsWith("file:")) out[name] = version;
  }
  return out;
}

function withPackageVersion(pkg, version) {
  const out = { ...pkg, version };
  if (pkg.dependencies) out.dependencies = ownDependencies(pkg.dependencies, version);
  return out;
}

function isOwnLockEntry(key, entry) {
  if (key === "") return OWN_PACKAGES.has(entry.name) || entry.name === "mokun";
  if (WORKSPACES.includes(key)) return true;
  return OWN_PACKAGES.has(key.replace(/^node_modules\//, "")) && !entry.link;
}

const CARGO_VERSION = /^(version = ")([^"]*)(")$/m;
const CARGO_LOCK_ENTRY = /^name = "([^"]+)"\nversion = "([^"]*)"$/gm;
const XCODE_VERSION = /(MARKETING_VERSION = )([^;]*)(;)/g;
const JSON_TOP_VERSION = /^( {2}"version": ")([^"]*)(")/m;
const TS_CONST_VERSION = /^(export const RELEASE_VERSION = ")([^"]*)(";)$/m;

/** The versions one file carries (one per entry it holds), read from its text. */
export function readSite(kind, text) {
  switch (kind) {
    case "package":
      return [JSON.parse(text).version];
    case "npm-lock": {
      const lock = JSON.parse(text);
      return Object.entries(lock.packages)
        .filter(([key, entry]) => isOwnLockEntry(key, entry))
        .map(([, entry]) => entry.version);
    }
    case "json-text":
      return [JSON_TOP_VERSION.exec(text)?.[2]];
    case "cargo":
      return [CARGO_VERSION.exec(text)?.[2]];
    case "cargo-lock":
      return [...text.matchAll(CARGO_LOCK_ENTRY)]
        .filter((m) => OWN_CRATES.has(m[1]))
        .map((m) => m[2]);
    case "xcode":
      return [...text.matchAll(XCODE_VERSION)].map((m) => m[2]);
    case "ts-const":
      return [TS_CONST_VERSION.exec(text)?.[2]];
    default:
      throw new Error(`unknown version site kind ${kind}`);
  }
}

/** The file's text with every release version entry set to `version`. */
export function writeSite(kind, text, version) {
  switch (kind) {
    case "package":
      return json(withPackageVersion(JSON.parse(text), version));
    case "npm-lock": {
      const lock = JSON.parse(text);
      const packages = {};
      for (const [key, entry] of Object.entries(lock.packages)) {
        packages[key] = isOwnLockEntry(key, entry) ? withPackageVersion(entry, version) : entry;
      }
      const top = lock.version === undefined ? {} : { version };
      return json({ ...lock, ...top, packages });
    }
    case "json-text":
      return text.replace(JSON_TOP_VERSION, `$1${version}$3`);
    case "cargo":
      return text.replace(CARGO_VERSION, `$1${version}$3`);
    case "cargo-lock":
      return text.replace(CARGO_LOCK_ENTRY, (line, name) =>
        OWN_CRATES.has(name) ? `name = "${name}"\nversion = "${version}"` : line
      );
    case "xcode":
      return text.replace(XCODE_VERSION, `$1${version}$3`);
    case "ts-const":
      return text.replace(TS_CONST_VERSION, `$1${version}$3`);
    default:
      throw new Error(`unknown version site kind ${kind}`);
  }
}

/** The release version: the root package.json `version`. */
export function releaseVersion(root = REPO_ROOT) {
  return JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).version;
}

/** Every site whose versions differ from the root's, or that holds none. */
export function versionMismatches(root = REPO_ROOT) {
  const expected = releaseVersion(root);
  const mismatches = [];
  for (const { file, kind } of VERSION_SITES) {
    const found = readSite(kind, readFileSync(path.join(root, file), "utf8"));
    const wrong = found.filter((version) => version !== expected);
    if (found.length === 0 || wrong.length > 0) {
      mismatches.push({ file, expected, found: found.length === 0 ? ["(none)"] : wrong });
    }
  }
  return mismatches;
}

/** Writes `version` into every site; returns the files whose text changed. */
export function setReleaseVersion(version, root = REPO_ROOT) {
  parseReleaseVersion(version);
  const changed = [];
  for (const { file, kind } of VERSION_SITES) {
    const full = path.join(root, file);
    const before = readFileSync(full, "utf8");
    const after = writeSite(kind, before, version);
    if (after !== before) {
      writeFileSync(full, after);
      changed.push(file);
    }
  }
  return changed;
}

function main([command, argument]) {
  if (!command) {
    console.log(releaseVersion());
    return 0;
  }
  if (command === "check") {
    const mismatches = versionMismatches();
    for (const { file, expected, found } of mismatches) {
      console.error(`${file}: ${found.join(", ")} (expected ${expected})`);
    }
    if (mismatches.length > 0) {
      console.error("Run: node scripts/release/version.mjs set <version>");
      return 1;
    }
    console.log(releaseVersion());
    return 0;
  }
  if (command === "set" && argument) {
    const version = nextVersion(releaseVersion(), argument);
    const changed = setReleaseVersion(version);
    console.log(`Mokun ${version}`);
    for (const file of changed) console.log(`  ${file}`);
    return 0;
  }
  console.error("usage: version.mjs [check | set <x.y.z | major | minor | patch>]");
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
