#!/usr/bin/env node
/**
 * Builds the small Mac updates: for each of the last published releases one Sparkle
 * delta that turns that release's app into the new one. Every delta is applied once and
 * the result compared with the new app; one that fails any step is left out, and a Mac
 * without a fitting delta downloads the whole disk image.
 *
 * Both apps are read from their disk images, since those bytes are what users have
 * installed. The new files are named after the build number they start from, the number
 * Sparkle compares; `make-appcast.mjs` finds them by that name (`deltasIn`).
 *
 *   node scripts/release/mac-deltas.mjs --dmg dist-mac/Mokun-1.2.0.dmg --version 1.2.0 \
 *     --tool <Sparkle>/bin/BinaryDelta --repo <owner/name> --work <empty dir> --out dist-mac
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { copyFile, mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { deltaName } from "./make-appcast.mjs";

const run = promisify(execFile);

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)$/;

function compareVersions(a, b) {
  const [left, right] = [a, b].map((v) => VERSION.exec(v).slice(1).map(Number));
  const at = left.findIndex((part, i) => part !== right[i]);
  return at < 0 ? 0 : left[at] - right[at];
}

/**
 * The newest published releases older than `version` that have a disk image.
 * @param {Array<{ tag_name: string, draft: boolean, prerelease: boolean, assets: Array<{ name: string, digest?: string, browser_download_url: string }> }>} releases
 */
export function earlierReleases(releases, version, count) {
  return releases
    .filter((r) => !r.draft && !r.prerelease && VERSION.test(r.tag_name))
    .filter((r) => compareVersions(r.tag_name, version) < 0)
    .sort((a, b) => compareVersions(b.tag_name, a.tag_name))
    .flatMap((r) => {
      const earlier = r.tag_name.replace(/^v/, "");
      const image = r.assets.find((asset) => asset.name === `Mokun-${earlier}.dmg`);
      if (!image?.digest?.startsWith("sha256:")) return [];
      const sha256 = image.digest.slice("sha256:".length);
      return [{ version: earlier, url: image.browser_download_url, sha256 }];
    })
    .slice(0, count);
}

async function sha256Of(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

async function download({ url, sha256 }, file) {
  if (existsSync(file) && (await sha256Of(file)) === sha256) return;
  await run("curl", ["-sSfL", "--retry", "3", "-o", file, url]);
  if ((await sha256Of(file)) !== sha256) throw new Error(`${url} has another checksum`);
}

/** Copies the app out of a disk image: reading the packed image over and over is slow. */
async function unpackApp(dmg, app) {
  const attach = ["attach", "-readonly", "-nobrowse", "-noautoopen", dmg];
  const { stdout } = await run("hdiutil", attach, { maxBuffer: Infinity });
  const mount = /\/Volumes\/.*$/m.exec(stdout)?.[0].trim();
  if (!mount) throw new Error(`${dmg} was not mounted`);
  try {
    await run("ditto", [path.join(mount, "Mokun.app"), app]);
  } finally {
    await run("hdiutil", ["detach", mount, "-force"]);
  }
}

/** Applies the delta like an update does and refuses a result that is not the new app. */
async function proveDelta(tool, { before, after, delta, result }) {
  await run(tool, ["apply", before, result, delta], { maxBuffer: Infinity });
  await run("diff", ["-rq", "--no-dereference", result, after]);
  await run("codesign", ["--verify", "--deep", "--strict", result]);
}

async function buildDelta({ tool, version, work, out }, earlier, after) {
  const dir = path.join(work, earlier.version);
  const [before, result] = ["before", "result"].map((name) => path.join(dir, name, "Mokun.app"));
  await mkdir(path.dirname(result), { recursive: true });
  try {
    const dmg = path.join(work, `Mokun-${earlier.version}.dmg`);
    await download(earlier, dmg);
    await unpackApp(dmg, before);
    const plist = path.join(before, "Contents/Info.plist");
    const { stdout } = await run("plutil", ["-extract", "CFBundleVersion", "raw", plist]);
    const name = deltaName(version, stdout.trim());
    const delta = path.join(dir, name);
    await run(tool, ["create", before, after, delta], { maxBuffer: Infinity });
    await proveDelta(tool, { before, after, delta, result });
    await copyFile(delta, path.join(out, name));
    return { name, bytes: (await stat(delta)).size };
  } finally {
    // The next release needs the room.
    await rm(dir, { recursive: true, force: true });
  }
}

async function publishedReleases(repo) {
  const { stdout } = await run("gh", ["api", `repos/${repo}/releases?per_page=30`], {
    maxBuffer: Infinity
  });
  return JSON.parse(stdout);
}

async function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      dmg: { type: "string" },
      version: { type: "string" },
      tool: { type: "string" },
      repo: { type: "string" },
      work: { type: "string" },
      out: { type: "string" },
      // One takes 15 to 25 minutes on the release runner, whose step ends after 60.
      count: { type: "string", default: "2" }
    }
  });
  for (const key of ["dmg", "version", "tool", "repo", "work", "out"]) {
    if (!values[key]) throw new Error(`missing --${key}`);
  }
  await mkdir(values.work, { recursive: true });
  const releases = await publishedReleases(values.repo);
  const earlier = earlierReleases(releases, values.version, Number(values.count));
  const after = path.join(values.work, "new", "Mokun.app");
  await unpackApp(values.dmg, after);
  for (const release of earlier) {
    try {
      const { name, bytes } = await buildDelta(values, release, after);
      console.log(`${name}: ${(bytes / 1e6).toFixed(1)} MB`);
    } catch (error) {
      const why = (error.stderr || error.message).trim().split("\n").at(-1);
      console.log(`::warning::no small update from ${release.version}: ${why}`);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(`mac-deltas: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
