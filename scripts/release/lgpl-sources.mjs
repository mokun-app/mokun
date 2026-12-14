#!/usr/bin/env node
/**
 * The LGPL source offer of one release: `third-party-sources-<version>.tar.gz`,
 * the exact upstream source of every LGPL component that ships, resolved from
 * the pin and lock files the build itself reads, so a bumped pin changes the
 * offer without anyone editing it.
 *
 *   libvips        scripts/bundle-package-lock.json (@img/sharp-libvips-*) → the libvips release
 *                  its versions.json names, plus the sharp-libvips build recipe at that tag
 *   ffmpeg (BtbN)  scripts/ffmpeg-pin.json → the FFmpeg commit and the build scripts commit
 *   Python         python-packages-pin.json + third-party-assets.json (python.licenses) →
 *                  the PyPI sdist of every LGPL package
 *   other          scripts/release/lgpl-sources.json
 *
 * Every download is verified against what upstream publishes (npm integrity,
 * PyPI sha256, the commit a GitHub archive records); the sha256 of each file goes
 * into SOURCES.json beside it. A component without a source fails the run.
 *
 *   node scripts/release/lgpl-sources.mjs --version 1.2.0 --out <dir>/third-party-sources-1.2.0.tar.gz
 *   node scripts/release/lgpl-sources.mjs --plan      list what would be fetched, offline
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { gunzipSync } from "node:zlib";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const readJson = (root, rel) => JSON.parse(readFileSync(path.join(root, rel), "utf8"));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** The commit id GitHub records in the pax header of an archive tarball (what `git get-tar-commit-id` reads). */
export function tarCommitId(tar) {
  const header = tar.subarray(0, 512);
  const name = header.subarray(0, 100).toString("latin1").replace(/\0.*$/, "");
  if (name !== "pax_global_header") return undefined;
  const size = Number.parseInt(
    header.subarray(124, 136).toString("latin1").replace(/\0.*$/, "").trim(),
    8
  );
  const body = tar.subarray(512, 512 + size).toString("latin1");
  return /comment=([0-9a-f]{40})/.exec(body)?.[1];
}

/**
 * What is to be fetched, from the repository's own pins; nothing is downloaded.
 * @returns {{ libvips: Array<{ version: string, resolved: string, integrity: string }>,
 *   ffmpeg: object, python: Array<{ name: string, version: string, license: string }>,
 *   archives: object[], replace: Record<string, string> }}
 */
export function planSources(root = ROOT) {
  const lock = readJson(root, "scripts/bundle-package-lock.json");
  const byVersion = new Map();
  for (const [key, entry] of Object.entries(lock.packages)) {
    if (!/^node_modules\/@img\/sharp-libvips-/.test(key) || entry.link) continue;
    if (!byVersion.has(entry.version)) {
      byVersion.set(entry.version, {
        version: entry.version,
        resolved: entry.resolved,
        integrity: entry.integrity
      });
    }
  }
  if (byVersion.size === 0)
    throw new Error("bundle-package-lock.json holds no @img/sharp-libvips-* package");

  const assets = readJson(root, "scripts/release/third-party-assets.json");
  const pins = readJson(root, "scripts/python-packages-pin.json").packages;
  const python = Object.entries(assets.python.licenses)
    .filter(([, license]) => /^LGPL/i.test(license))
    .map(([name, license]) => {
      const pin = pins[name];
      if (!pin)
        throw new Error(
          `${name} is LGPL in third-party-assets.json but has no python-packages-pin.json entry`
        );
      return { name, version: pin.version, license };
    });

  const extras = readJson(root, "scripts/release/lgpl-sources.json");
  return {
    libvips: [...byVersion.values()],
    ffmpeg: readJson(root, "scripts/ffmpeg-pin.json"),
    python,
    archives: extras.archives,
    replace: extras.replace
  };
}

/**
 * @typedef {{ id: string, name: string, license: string, version: string, url: string,
 *   file: string, verify: { sha256?: string, commit?: string }, replace: string, note?: string }} SourceItem
 * @typedef {{ bytes: (url: string) => Promise<Buffer> }} Io
 */

/** Reads `package/versions.json` out of an npm tarball (a gzip of a tar with a flat enough layout). */
export function readTarEntry(tarGz, wanted) {
  const tar = gunzipSync(tarGz);
  for (let offset = 0; offset + 512 <= tar.length; ) {
    const name = tar
      .subarray(offset, offset + 100)
      .toString("latin1")
      .replace(/\0.*$/, "");
    if (name === "") break;
    const size = Number.parseInt(
      tar
        .subarray(offset + 124, offset + 136)
        .toString("latin1")
        .replace(/\0.*$/, "")
        .trim(),
      8
    );
    if (name === wanted) return tar.subarray(offset + 512, offset + 512 + size);
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return undefined;
}

function checkIntegrity(bytes, integrity, what) {
  const [algorithm, expected] = integrity.split("-");
  const actual = createHash(algorithm).update(bytes).digest("base64");
  if (actual !== expected) throw new Error(`${what}: integrity mismatch (${algorithm})`);
}

/** Turns the plan into concrete downloads; reads the npm tarball and PyPI for what the pins do not hold. */
export async function resolveSources(plan, io) {
  /** @type {SourceItem[]} */
  const items = [];
  for (const lib of plan.libvips) {
    const tarball = await io.bytes(lib.resolved);
    checkIntegrity(tarball, lib.integrity, lib.resolved);
    const versions = readTarEntry(tarball, "package/versions.json");
    const vips = versions ? JSON.parse(versions.toString("utf8")).vips : undefined;
    if (!vips) throw new Error(`${lib.resolved} names no libvips version in versions.json`);
    items.push(
      {
        id: `libvips-${vips}`,
        name: "libvips",
        license: "LGPL-3.0-or-later",
        version: vips,
        url: `https://github.com/libvips/libvips/releases/download/v${vips}/vips-${vips}.tar.xz`,
        file: `vips-${vips}.tar.xz`,
        verify: {},
        replace: plan.replace.libvips
      },
      {
        id: `sharp-libvips-${lib.version}`,
        name: "sharp-libvips (build recipe and pinned dependency versions of the shipped libvips)",
        license: "Apache-2.0",
        version: lib.version,
        url: `https://github.com/lovell/sharp-libvips/archive/refs/tags/v${lib.version}.tar.gz`,
        file: `sharp-libvips-${lib.version}.tar.gz`,
        verify: {},
        replace: plan.replace.libvips,
        note: `dependency versions of this build: ${JSON.stringify(JSON.parse(versions.toString("utf8")))}`
      }
    );
  }

  const ff = plan.ffmpeg;
  const github = (repoUrl, commit) => `${repoUrl.replace(/\.git$/, "")}/archive/${commit}.tar.gz`;
  items.push(
    {
      id: `ffmpeg-${ff.ffmpegSource.commit.slice(0, 12)}`,
      name: "FFmpeg (BtbN LGPL build)",
      license: ff.license,
      version: ff.ffmpegVersion,
      url: github(ff.ffmpegSource.mirror, ff.ffmpegSource.commit),
      file: `ffmpeg-${ff.ffmpegSource.commit}.tar.gz`,
      verify: { commit: ff.ffmpegSource.commit },
      replace: plan.replace.ffmpeg
    },
    {
      id: `btbn-build-scripts-${ff.buildScriptsCommit.slice(0, 12)}`,
      name: "BtbN/FFmpeg-Builds (build scripts: configure flags and the versions of every library linked in)",
      license: "MIT",
      version: ff.tag,
      url: github(`https://github.com/${ff.repo}`, ff.buildScriptsCommit),
      file: `ffmpeg-builds-${ff.buildScriptsCommit}.tar.gz`,
      verify: { commit: ff.buildScriptsCommit },
      replace: plan.replace.ffmpeg
    }
  );

  for (const pkg of plan.python) {
    const meta = JSON.parse(
      (await io.bytes(`https://pypi.org/pypi/${pkg.name}/${pkg.version}/json`)).toString("utf8")
    );
    const sdist = meta.urls.find((u) => u.packagetype === "sdist");
    if (!sdist) throw new Error(`${pkg.name} ${pkg.version} has no sdist on PyPI`);
    items.push({
      id: `${pkg.name}-${pkg.version}`,
      name: pkg.name,
      license: pkg.license,
      version: pkg.version,
      url: sdist.url,
      file: path.basename(new URL(sdist.url).pathname),
      verify: { sha256: sdist.digests.sha256 },
      replace: plan.replace.python
    });
  }

  for (const archive of plan.archives) {
    items.push({
      id: archive.id,
      name: archive.name,
      license: archive.license,
      version: archive.version,
      url: archive.url,
      file: path.basename(new URL(archive.url).pathname),
      verify: {},
      replace: plan.replace[archive.id],
      note: archive.evidence
    });
  }
  return items;
}

/** Downloads and verifies every item into `dir`; returns the records for SOURCES.json. */
export async function fetchSources(items, io, dir) {
  mkdirSync(dir, { recursive: true });
  const records = [];
  for (const item of items) {
    const bytes = await io.bytes(item.url);
    const digest = sha256(bytes);
    if (item.verify.sha256 && item.verify.sha256 !== digest) {
      throw new Error(`${item.id}: sha256 ${digest} is not the published ${item.verify.sha256}`);
    }
    if (item.verify.commit) {
      const commit = tarCommitId(gunzipSync(bytes));
      if (commit !== item.verify.commit) {
        throw new Error(
          `${item.id}: archive is commit ${commit ?? "(unknown)"}, expected ${item.verify.commit}`
        );
      }
    }
    writeFileSync(path.join(dir, item.file), bytes);
    const { verify, ...rest } = item;
    records.push({
      ...rest,
      sha256: digest,
      size: bytes.length,
      verifiedAgainst:
        Object.keys(verify).join(", ") || "recorded only (upstream publishes no checksum)"
    });
  }
  return records;
}

/** The README of the archive: what is in it and how a recipient replaces each library. */
export function offerText(version, records) {
  const replace = [...new Set(records.map((r) => r.replace).filter(Boolean))];
  return [
    `Mokun ${version}: corresponding source of the LGPL components`,
    "",
    "Mokun ships these components under the GNU Lesser General Public License. This archive holds the",
    "exact upstream source of the versions in this release (SOURCES.json lists each file, its origin and",
    "its sha256). Mokun itself is Apache-2.0; the LGPL parts are separate libraries or programs that it",
    "loads or starts, never modified.",
    "",
    "Components:",
    ...records.map((r) => `  ${r.name} ${r.version} (${r.license}): ${r.file}\n    from ${r.url}`),
    "",
    "Replacing a library with your own build:",
    ...replace.map((text) => `  - ${text}`),
    "",
    "A signed macOS app keeps its seal only while its files are unchanged: after replacing a file, re-sign",
    "the app (`scripts/sign-mac-app.sh` in the Mokun repository) or run it with your own signature.",
    ""
  ].join("\n");
}

const defaultIo = {
  async bytes(url) {
    const response = await fetch(url, { redirect: "follow" });
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  }
};

/** Builds the archive at `out`. */
export async function buildOffer({ version, out, root = ROOT, io = defaultIo }) {
  const items = await resolveSources(planSources(root), io);
  const stage = mkdtempSync(path.join(tmpdir(), "mokun-sources-"));
  try {
    const name = `third-party-sources-${version}`;
    const dir = path.join(stage, name);
    const records = await fetchSources(items, io, dir);
    writeFileSync(
      path.join(dir, "SOURCES.json"),
      `${JSON.stringify({ version, components: records }, null, 2)}\n`
    );
    writeFileSync(path.join(dir, "README.txt"), offerText(version, records));
    mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    execFileSync("tar", ["-czf", path.resolve(out), "-C", stage, name]);
    return records;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

async function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: { version: { type: "string" }, out: { type: "string" }, plan: { type: "boolean" } }
  });
  if (values.plan) {
    console.log(JSON.stringify(planSources(), null, 2));
    return;
  }
  if (!values.version || !values.out)
    throw new Error("usage: lgpl-sources.mjs --version <x.y.z> --out <file.tar.gz> | --plan");
  const records = await buildOffer({ version: values.version, out: values.out });
  for (const r of records) console.log(`${r.id}  ${r.sha256}  ${r.verifiedAgainst}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`lgpl-sources: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
