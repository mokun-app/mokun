/**
 * Stage the pinned ripgrep (`rg`) and ast-grep executables for the Linux and
 * Windows app — the agent's workspace search and structural search. The macOS
 * app copies them from Homebrew instead (`scripts/bundle-native-tools.sh`).
 *
 *   <toolsBin>/rg[.exe], <toolsBin>/ast-grep[.exe]   the unmodified release executables
 *   <toolsBin>/../licenses/<tool>/*                   the licence texts of each
 *
 * Pin: `scripts/search-tools-pin.json` (archive, executable and licence sha256
 * per target; rewrite it with `scripts/update-search-tools-pin.mjs`). A digest
 * mismatch always fails; a download failure fails in strict (release) mode and
 * warns otherwise — search then falls back to the slower in-process scan. The
 * runtime finds them in `$MOKUN_RESOURCES/tools/bin` (`utils/bundled-tools.ts`).
 *
 * CLI: node scripts/stage-search-tools.mjs [--tools <bin dir>] [--target <triple>] [--strict]
 */

import { chmodSync, copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { targetTriple } from "./stage-backend-bundle.mjs";
import { extractMember } from "./stage-ffmpeg.mjs";
import { downloadVerified, sha256File } from "./stage-python-runtime.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const SEARCH_TOOLS_PIN = path.join("scripts", "search-tools-pin.json");

/** The targets the Tauri app is built for. */
export const TAURI_TARGETS = [
  "x86_64-unknown-linux-gnu",
  "aarch64-unknown-linux-gnu",
  "x86_64-pc-windows-msvc",
  "aarch64-pc-windows-msvc"
];

/** macOS bundles its own copies (Homebrew); every other Tauri target stages these. */
export function shipsSearchTools(target) {
  return TAURI_TARGETS.includes(target);
}

const HEX64 = /^[0-9a-f]{64}$/;

/** The pinned asset of one tool for a target; throws for an unpinned or incomplete one. */
export function resolveSearchToolAsset(tool, target) {
  const entry = tool.targets?.[target];
  if (!entry) throw new Error(`${SEARCH_TOOLS_PIN} ${tool.name}: no asset for ${target}`);
  for (const field of ["asset", "url", "binaryPath"]) {
    if (typeof entry[field] !== "string" || entry[field].length === 0) {
      throw new Error(`${SEARCH_TOOLS_PIN} ${tool.name} ${target}: missing ${field}`);
    }
  }
  for (const field of ["sha256", "binarySha256"]) {
    if (!HEX64.test(entry[field] ?? "")) {
      throw new Error(`${SEARCH_TOOLS_PIN} ${tool.name} ${target}: ${field} is not a sha256`);
    }
  }
  if (!entry.url.startsWith(`https://github.com/${tool.repo}/releases/download/`)) {
    throw new Error(
      `${SEARCH_TOOLS_PIN} ${tool.name} ${target}: url is not a ${tool.repo} release`
    );
  }
  return entry;
}

function executableName(tool, target) {
  return target.endsWith("-pc-windows-msvc") ? `${tool.binary}.exe` : tool.binary;
}

async function verifiedMember(archive, member, digest, scratch) {
  const extracted = extractMember(archive, member, scratch);
  const got = await sha256File(extracted);
  if (got !== digest) throw new Error(`sha256 mismatch for ${member}: got ${got}, want ${digest}`);
  return extracted;
}

async function stageTool(tool, { target, toolsBin, licensesDir, cacheDir, fetchImpl }) {
  const entry = resolveSearchToolAsset(tool, target);
  const archive = path.join(cacheDir, entry.asset);
  await downloadVerified(entry.url, entry.sha256, archive, fetchImpl);
  const scratch = path.join(cacheDir, `extract-${tool.name}`);
  rmSync(scratch, { recursive: true, force: true });
  try {
    const executable = path.join(toolsBin, executableName(tool, target));
    copyFileSync(
      await verifiedMember(archive, entry.binaryPath, entry.binarySha256, scratch),
      executable
    );
    chmodSync(executable, 0o755);
    const licenseDir = path.join(licensesDir, tool.name);
    mkdirSync(licenseDir, { recursive: true });
    for (const license of entry.licenses ?? []) {
      copyFileSync(
        await verifiedMember(archive, license.path, license.sha256, scratch),
        path.join(licenseDir, path.posix.basename(license.path))
      );
    }
    if (tool.licenseText) {
      const text = path.join(cacheDir, `${tool.name}-LICENSE`);
      await downloadVerified(tool.licenseText.url, tool.licenseText.sha256, text, fetchImpl);
      copyFileSync(text, path.join(licenseDir, "LICENSE"));
    }
    writeFileSync(
      path.join(licenseDir, "NOTICE.txt"),
      `${tool.name} ${tool.version} (${tool.license}), the unmodified release executable from https://github.com/${tool.repo}/releases/tag/${tool.tag}\n`
    );
    return executable;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * Stage every pinned search tool for `target` into `toolsBin`, its licences
 * beside it. Leaves other files in `toolsBin` (whisper-cli) alone.
 * @returns {Promise<{ staged: string[], reason?: string }>}
 */
export async function stageSearchTools({
  root = ROOT,
  toolsBin,
  target = targetTriple(process.platform, process.arch),
  strict = false,
  cacheDir = process.env.MOKUN_SEARCH_TOOLS_CACHE || path.join(root, ".cache", "search-tools"),
  fetchImpl = fetch,
  log = console.error
}) {
  if (!shipsSearchTools(target)) {
    log(`[search-tools] ${target}: not staged (macOS bundles them from Homebrew)`);
    return { staged: [], reason: "macOS bundles them from Homebrew" };
  }
  const pin = JSON.parse(await readFile(path.join(root, SEARCH_TOOLS_PIN), "utf8"));
  const licensesDir = path.join(path.dirname(toolsBin), "licenses");
  mkdirSync(toolsBin, { recursive: true });
  mkdirSync(cacheDir, { recursive: true });
  const staged = [];
  for (const tool of pin.tools) {
    try {
      staged.push(await stageTool(tool, { target, toolsBin, licensesDir, cacheDir, fetchImpl }));
      log(`[search-tools] staged ${tool.name} ${tool.version} for ${target}`);
    } catch (error) {
      const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
      if (strict || /sha256 mismatch|digest mismatch/.test(reason)) {
        throw new Error(`${tool.name} staging failed: ${reason}`);
      }
      log(`[search-tools] WARNING: ${tool.name} not staged (${reason})`);
    }
  }
  return { staged };
}

function argValue(args, flag) {
  const inline = args.find((arg) => arg.startsWith(`${flag}=`));
  if (inline) return inline.slice(flag.length + 1);
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const toolsBin = path.resolve(
    argValue(args, "--tools") ?? path.join(ROOT, "apps/tauri-gui/src-tauri/resources/tools/bin")
  );
  const target = argValue(args, "--target");
  try {
    await stageSearchTools({
      toolsBin,
      strict: args.includes("--strict"),
      ...(target ? { target } : {})
    });
  } catch (error) {
    console.error(`[search-tools] ✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
