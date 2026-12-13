/**
 * Rewrite `scripts/search-tools-pin.json` for the Linux / Windows builds of
 * ripgrep and ast-grep (the macOS app copies them from Homebrew,
 * `bundle-native-tools.sh`). For each tool and Tauri target it takes the
 * official release asset, records GitHub's archive digest (re-checked on
 * download), lists the archive to find the executable and the licence files,
 * and records their digests. ast-grep's archives carry no licence text: its
 * LICENSE is pinned from the repository at the release tag. Review the diff
 * like any dependency bump.
 *
 * CLI: node scripts/update-search-tools-pin.mjs <ripgrep-version> <ast-grep-version>
 *      (GITHUB_TOKEN optional)
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { extractMember } from "./stage-ffmpeg.mjs";
import { downloadVerified, sha256File, tarExecutable } from "./stage-python-runtime.mjs";
import { SEARCH_TOOLS_PIN, TAURI_TARGETS } from "./stage-search-tools.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [rgVersion, astGrepVersion] = process.argv.slice(2);
if (!rgVersion || !astGrepVersion) {
  console.error("usage: update-search-tools-pin.mjs <ripgrep-version> <ast-grep-version>");
  process.exit(1);
}
const headers = {
  accept: "application/vnd.github+json",
  ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {})
};
const cache = path.join(root, ".cache", "search-tools");
mkdirSync(cache, { recursive: true });

async function releaseAssets(repo, tag) {
  const response = await fetch(`https://api.github.com/repos/${repo}/releases/tags/${tag}`, {
    headers
  });
  if (!response.ok) throw new Error(`GitHub ${repo}@${tag}: HTTP ${response.status}`);
  return (await response.json()).assets;
}

function listArchive(archive) {
  const flags = archive.endsWith(".zip") ? "-tf" : "-tzf";
  return execFileSync(tarExecutable(), [flags, archive], { encoding: "utf8" })
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.endsWith("/"));
}

async function memberDigest(archive, member) {
  const scratch = path.join(cache, "extract");
  rmSync(scratch, { recursive: true, force: true });
  try {
    return await sha256File(extractMember(archive, member, scratch));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

async function pinTool({ name, repo, tag, version, binary, license, assetFor, licenseMembers }) {
  const assets = await releaseAssets(repo, tag);
  const targets = {};
  for (const target of TAURI_TARGETS) {
    const assetName = assetFor(target);
    const asset = assets.find((entry) => entry.name === assetName);
    if (!asset) throw new Error(`${repo}@${tag} has no asset ${assetName}`);
    const sha256 = String(asset.digest ?? "").replace(/^sha256:/, "");
    if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error(`${assetName}: no sha256 digest`);
    const archive = path.join(cache, assetName);
    await downloadVerified(asset.browser_download_url, sha256, archive);
    const members = listArchive(archive);
    const exe = target.endsWith("-pc-windows-msvc") ? `${binary}.exe` : binary;
    const binaryPath = members.find((member) => path.posix.basename(member) === exe);
    if (!binaryPath) throw new Error(`${assetName} has no ${exe}`);
    const licenses = [];
    for (const wanted of licenseMembers) {
      const member = members.find((entry) => path.posix.basename(entry) === wanted);
      if (member) licenses.push({ path: member, sha256: await memberDigest(archive, member) });
    }
    targets[target] = {
      asset: assetName,
      url: asset.browser_download_url,
      sha256,
      binaryPath,
      binarySha256: await memberDigest(archive, binaryPath),
      ...(licenses.length > 0 ? { licenses } : {})
    };
    console.error(`[search-tools] ${name} ${version} ${target}: ${binaryPath}`);
  }
  return { name, repo, version, tag, binary, license, targets };
}

async function pinnedText(url) {
  const file = path.join(cache, `${path.basename(new URL(url).pathname)}.${Date.now()}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  const sha256 = await sha256File(file);
  rmSync(file, { force: true });
  return { url, sha256 };
}

const ripgrep = await pinTool({
  name: "ripgrep",
  repo: "BurntSushi/ripgrep",
  tag: rgVersion,
  version: rgVersion,
  binary: "rg",
  license: "Unlicense OR MIT",
  assetFor: (target) =>
    `ripgrep-${rgVersion}-${target}.${target.endsWith("-pc-windows-msvc") ? "zip" : "tar.gz"}`,
  licenseMembers: ["UNLICENSE", "LICENSE-MIT", "COPYING"]
});
const astGrep = await pinTool({
  name: "ast-grep",
  repo: "ast-grep/ast-grep",
  tag: astGrepVersion,
  version: astGrepVersion,
  binary: "ast-grep",
  license: "MIT",
  assetFor: (target) => `app-${target}.zip`,
  licenseMembers: ["LICENSE"]
});
astGrep.licenseText = await pinnedText(
  `https://raw.githubusercontent.com/ast-grep/ast-grep/${astGrepVersion}/LICENSE`
);

const pin = {
  comment:
    "ripgrep and ast-grep for the Linux / Windows app (workspace search, structural search); macOS copies them from Homebrew (scripts/bundle-native-tools.sh). Official release assets, unmodified. scripts/stage-search-tools.mjs downloads each archive, verifies its sha256, extracts ONLY the executable (and the licence files it carries), each sha256-checked, into resources/tools/bin. Rewrite with `node scripts/update-search-tools-pin.mjs <ripgrep-version> <ast-grep-version>`.",
  tools: [ripgrep, astGrep]
};
writeFileSync(path.join(root, SEARCH_TOOLS_PIN), `${JSON.stringify(pin, null, 2)}\n`);
console.error(`[search-tools] wrote ${SEARCH_TOOLS_PIN}`);
