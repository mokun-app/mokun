/**
 * Move `scripts/llama-cpp-pin.json` to another llama.cpp release: records the
 * archive of every target with GitHub's asset digest and the licence text at
 * that tag, then stages the build for this host and checks that it starts and
 * still knows every option Mokun passes. The pin is written only when that
 * holds. Review the diff and run the engine tests like for any dependency bump.
 *
 * Upstream releases many builds a day. Without a tag this takes the newest one
 * that has been out for `COOLDOWN_DAYS` — the wait Dependabot has as well.
 *
 * CLI: node scripts/update-llama-cpp-pin.mjs [<tag>]   (GITHUB_TOKEN optional)
 */

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { LLAMA_CPP_ASSETS, LLAMA_CPP_PIN, stageAndCheckLlamaCpp } from "./stage-llama-cpp.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO = "ggml-org/llama.cpp";
const DAY_MS = 24 * 60 * 60 * 1000;
/** `cooldown.default-days` in `.github/dependabot.yml`. */
export const COOLDOWN_DAYS = 3;

/** The newest release that is old enough and has an archive for every target. */
export function pickRelease(releases, now) {
  return releases
    .filter((release) => /^b\d+$/.test(release.tag_name) && !release.draft)
    .filter((release) => now - Date.parse(release.published_at) >= COOLDOWN_DAYS * DAY_MS)
    .filter((release) => {
      const names = new Set(release.assets.map((asset) => asset.name));
      return Object.values(LLAMA_CPP_ASSETS).every((name) => names.has(name(release.tag_name)));
    })
    .sort((a, b) => Number(b.tag_name.slice(1)) - Number(a.tag_name.slice(1)))[0];
}

/** The `targets` block of a release; throws when an archive or its digest is missing. */
export function pinnedTargets(release) {
  return Object.fromEntries(
    Object.entries(LLAMA_CPP_ASSETS).map(([target, assetName]) => {
      const name = assetName(release.tag_name);
      const asset = release.assets.find((candidate) => candidate.name === name);
      const sha256 = String(asset?.digest ?? "").replace(/^sha256:/, "");
      if (!asset) throw new Error(`${REPO}@${release.tag_name} has no asset ${name}`);
      if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error(`${name}: no sha256 digest`);
      return [target, { url: asset.browser_download_url, sha256 }];
    })
  );
}

async function github(route) {
  const response = await fetch(`https://api.github.com/repos/${REPO}/${route}`, {
    headers: {
      accept: "application/vnd.github+json",
      ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {})
    }
  });
  if (!response.ok) throw new Error(`GitHub ${route}: HTTP ${response.status}`);
  return response.json();
}

/** Release pages until one is old enough: a page covers little more than a day. */
async function newestSettledRelease() {
  for (let page = 1; page <= 10; page += 1) {
    const release = pickRelease(await github(`releases?per_page=100&page=${page}`), Date.now());
    if (release) return release;
  }
  throw new Error(`no ${REPO} release older than ${COOLDOWN_DAYS} days found`);
}

async function main(tag) {
  const pinPath = path.join(ROOT, LLAMA_CPP_PIN);
  const previous = JSON.parse(readFileSync(pinPath, "utf8"));
  const release = tag ? await github(`releases/tags/${tag}`) : await newestSettledRelease();
  const licenseUrl = `https://raw.githubusercontent.com/${REPO}/${release.tag_name}/LICENSE`;
  const license = await fetch(licenseUrl);
  if (!license.ok) throw new Error(`${licenseUrl}: HTTP ${license.status}`);
  const pin = {
    ...previous,
    tag: release.tag_name,
    publishedAt: release.published_at,
    licenseText: {
      url: licenseUrl,
      sha256: createHash("sha256")
        .update(Buffer.from(await license.arrayBuffer()))
        .digest("hex")
    },
    targets: pinnedTargets(release)
  };
  // A root of its own, so the check runs on the new pin before it replaces the old one.
  const trial = path.join(ROOT, ".cache", "llama-cpp", "trial");
  rmSync(trial, { recursive: true, force: true });
  mkdirSync(path.join(trial, "scripts"), { recursive: true });
  const text = `${JSON.stringify(pin, null, 2)}\n`;
  writeFileSync(path.join(trial, LLAMA_CPP_PIN), text);
  try {
    await stageAndCheckLlamaCpp({
      root: trial,
      dest: path.join(trial, "engine"),
      cacheDir: path.join(ROOT, ".cache", "llama-cpp"),
      strict: true
    });
  } finally {
    rmSync(trial, { recursive: true, force: true });
  }
  writeFileSync(pinPath, text);
  console.error(`[llama-cpp] ${previous.tag} → ${pin.tag} (${pin.publishedAt})`);
  console.error("[llama-cpp] now run: node scripts/release/third-party-notices.mjs");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main(process.argv[2]);
  } catch (error) {
    console.error(`[llama-cpp] ✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
