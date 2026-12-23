/**
 * Stage the pinned llama.cpp engine — the server Mokun runs local chat models
 * with — for every product (macOS `bundle-runtime.sh`, Tauri
 * `prepare-backend-sidecar.mjs`).
 *
 *   <dest>/llama-server[.exe], llama-fit-params[.exe]   the two programs Mokun starts
 *   <dest>/<libraries>                                  what they load (Metal on macOS, Vulkan
 *                                                       plus every CPU variant elsewhere)
 *   <dest>/LICENSE, NOTICE.txt                          licence and origin
 *
 * Pin: `scripts/llama-cpp-pin.json` (official release archive + sha256 per
 * target; move it with `npm run llama-cpp:update-pin`). A digest mismatch
 * always fails; a download failure fails in strict (release) mode and warns
 * otherwise. When the target is this host, the staged server must start and
 * know every option Mokun passes it (`requiredOptions` in the pin).
 *
 * The runtime resolves `$MOKUN_RESOURCES/llama-cpp`.
 *
 * CLI: node scripts/stage-llama-cpp.mjs [--dest <dir>] [--target <triple>] [--strict]
 */

import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readlinkSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { targetTriple } from "./stage-backend-bundle.mjs";
import { extractArchive } from "./stage-ffmpeg.mjs";
import { downloadVerified, sha256File } from "./stage-python-runtime.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const LLAMA_CPP_PIN = path.join("scripts", "llama-cpp-pin.json");

/** Runs models; answers "what fits" from a model's header without loading it. */
export const LLAMA_CPP_PROGRAMS = ["llama-server", "llama-fit-params"];

/** Every target Mokun ships, and the name upstream gives its archive. */
export const LLAMA_CPP_ASSETS = {
  "aarch64-apple-darwin": (tag) => `llama-${tag}-bin-macos-arm64.tar.gz`,
  "x86_64-unknown-linux-gnu": (tag) => `llama-${tag}-bin-ubuntu-vulkan-x64.tar.gz`,
  "aarch64-unknown-linux-gnu": (tag) => `llama-${tag}-bin-ubuntu-vulkan-arm64.tar.gz`,
  "x86_64-pc-windows-msvc": (tag) => `llama-${tag}-bin-win-vulkan-x64.zip`,
  "aarch64-pc-windows-msvc": (tag) => `llama-${tag}-bin-win-vulkan-arm64.zip`
};

const HEX64 = /^[0-9a-f]{64}$/;

/** The pinned archive of a target; throws for an unpinned or incomplete one. */
export function resolveLlamaCppAsset(pin, target) {
  const entry = pin.targets?.[target];
  if (!entry) throw new Error(`${LLAMA_CPP_PIN} has no asset for target ${target}`);
  if (!HEX64.test(entry.sha256 ?? "")) {
    throw new Error(`${LLAMA_CPP_PIN} ${target}: sha256 is not a sha256`);
  }
  if (!entry.url?.startsWith(`https://github.com/${pin.repo}/releases/download/${pin.tag}/`)) {
    throw new Error(`${LLAMA_CPP_PIN} ${target}: url is not a ${pin.repo}@${pin.tag} asset`);
  }
  return entry;
}

export function llamaCppExecutableName(program, target) {
  return target.endsWith("-pc-windows-msvc") ? `${program}.exe` : program;
}

/**
 * Whether a file of the archive ships. Out: the other command line tools with
 * their `*-impl` libraries, and the RPC backend — it opens a model to the
 * network and Mokun never uses it. The macOS build links the RPC library, so
 * there it has to stay.
 */
export function shipsArchiveFile(name, target) {
  if (/^licen[cs]e/i.test(name)) return true;
  const library = /\.(dll|dylib)$|\.so(\.\d+)*$/.test(name);
  if (!library) {
    return LLAMA_CPP_PROGRAMS.some((program) => name === llamaCppExecutableName(program, target));
  }
  const impl = /^(?:lib)?(.+)-impl\./.exec(name)?.[1];
  if (impl) return LLAMA_CPP_PROGRAMS.includes(impl);
  if (/^(lib)?ggml-rpc\./.test(name)) return target.endsWith("-apple-darwin");
  return true;
}

/**
 * The real files of an unpacked archive under the one name programs load them
 * by. Archives carry `libx.so -> libx.so.1 -> libx.so.1.2.0`; loaders ask for
 * the middle one, and bundlers that follow links would ship three copies.
 * @returns {{ source: string, name: string }[]}
 */
export function archiveFiles(folder) {
  const entries = readdirSync(folder).sort();
  const loadedAs = new Map();
  for (const name of entries) {
    const file = path.join(folder, name);
    if (!lstatSync(file).isSymbolicLink()) continue;
    const linked = readlinkSync(file);
    if (!lstatSync(path.join(folder, linked)).isSymbolicLink()) loadedAs.set(linked, name);
  }
  return entries
    .filter((name) => lstatSync(path.join(folder, name)).isFile())
    .map((name) => ({ source: path.join(folder, name), name: loadedAs.get(name) ?? name }));
}

/** The folder of the unpacked archive that holds the server. */
function programFolder(folder, target) {
  const server = llamaCppExecutableName("llama-server", target);
  const nested = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(folder, entry.name));
  const found = [folder, ...nested].find((candidate) => readdirSync(candidate).includes(server));
  if (!found) throw new Error(`the archive has no ${server}`);
  return found;
}

function llamaCppNotice(pin, entry) {
  return [
    `llama.cpp ${pin.tag} (${pin.license}), the unmodified release build`,
    `https://github.com/${pin.repo}/releases/tag/${pin.tag}`,
    `${path.posix.basename(entry.url)} (sha256 ${entry.sha256})`,
    "",
    "Mokun runs it as a separate program. Only the server, the memory estimator and",
    "the libraries they load are in this folder.",
    ""
  ].join("\n");
}

/** Names of `options` the server's help does not list. */
export function missingOptions(help, options) {
  const known = new Set(help.match(/--?[a-z][a-z0-9-]*/g) ?? []);
  return options.filter((option) => !known.has(option));
}

/**
 * Start the staged server once. Returns a note when only this build host is
 * too old for it (the arm64 Linux build needs a newer glibc than the image the
 * packages are built on); throws when the engine itself is wrong.
 */
export function checkStagedServer(server, pin) {
  const run = spawnSync(server, ["--help"], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  const output = `${run.stdout ?? ""}${run.stderr ?? ""}`;
  if (/version `GLIBC(XX)?_[\d.]+' not found/.test(output)) {
    return "not started here: this host's C library is older than the engine needs";
  }
  if (run.error || run.status !== 0) {
    const reason = run.error?.message ?? output.trim().split("\n").at(-1);
    throw new Error(`the staged llama-server does not start (${run.status}): ${reason}`);
  }
  const missing = missingOptions(output, pin.requiredOptions);
  if (missing.length > 0) {
    throw new Error(`llama.cpp ${pin.tag} no longer knows ${missing.join(", ")}`);
  }
  return undefined;
}

/**
 * Stage the engine for `target` into `dest` (replaced). `dest` always exists
 * afterwards so the Tauri resource mapping resolves on every host.
 * @returns {Promise<{ staged: boolean, binary?: string, sha256?: string, tag?: string,
 *   reason?: string }>}
 */
export async function stageLlamaCpp({
  root = ROOT,
  dest,
  target = targetTriple(process.platform, process.arch),
  strict = false,
  cacheDir = process.env.MOKUN_LLAMA_CPP_CACHE || path.join(root, ".cache", "llama-cpp"),
  fetchImpl = fetch,
  log = console.error
}) {
  const pin = JSON.parse(await readFile(path.join(root, LLAMA_CPP_PIN), "utf8"));
  const entry = resolveLlamaCppAsset(pin, target);
  const archive = path.join(cacheDir, path.posix.basename(entry.url));
  const license = path.join(cacheDir, `LICENSE-${pin.tag}`);
  const scratch = path.join(cacheDir, `extract-${target}`);
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  mkdirSync(cacheDir, { recursive: true });
  try {
    await downloadVerified(entry.url, entry.sha256, archive, fetchImpl);
    await downloadVerified(pin.licenseText.url, pin.licenseText.sha256, license, fetchImpl);
  } catch (error) {
    const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
    if (strict || /sha256 mismatch/.test(reason)) {
      throw new Error(`llama.cpp staging failed: ${reason}`);
    }
    log(`[llama-cpp] WARNING: not staged (${reason}) — Mokun then runs no local models itself`);
    return { staged: false, reason };
  }
  rmSync(scratch, { recursive: true, force: true });
  try {
    extractArchive(archive, scratch);
    for (const { source, name } of archiveFiles(programFolder(scratch, target))) {
      if (!shipsArchiveFile(name, target)) continue;
      copyFileSync(source, path.join(dest, name));
      chmodSync(path.join(dest, name), 0o755);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  copyFileSync(license, path.join(dest, "LICENSE"));
  writeFileSync(path.join(dest, "NOTICE.txt"), llamaCppNotice(pin, entry));
  const binary = path.join(dest, llamaCppExecutableName("llama-server", target));
  log(`[llama-cpp] staged ${pin.tag} for ${target} at ${dest}`);
  return { staged: true, binary, sha256: await sha256File(binary), tag: pin.tag };
}

/** `stageLlamaCpp`, then start it when this host is the target. */
export async function stageAndCheckLlamaCpp(options) {
  const target = options.target ?? targetTriple(process.platform, process.arch);
  const staged = await stageLlamaCpp({ ...options, target });
  if (staged.staged && target === targetTriple(process.platform, process.arch)) {
    const pin = JSON.parse(await readFile(path.join(options.root ?? ROOT, LLAMA_CPP_PIN), "utf8"));
    const note = checkStagedServer(staged.binary, pin);
    (options.log ?? console.error)(`[llama-cpp] ${note ?? "starts and knows every option"}`);
  }
  return staged;
}

function argValue(args, flag) {
  const inline = args.find((arg) => arg.startsWith(`${flag}=`));
  if (inline) return inline.slice(flag.length + 1);
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const dest = path.resolve(
    argValue(args, "--dest") ?? path.join(ROOT, "apps/tauri-gui/src-tauri/resources/llama-cpp")
  );
  const target = argValue(args, "--target");
  try {
    await stageAndCheckLlamaCpp({
      dest,
      strict: args.includes("--strict"),
      ...(target ? { target } : {})
    });
  } catch (error) {
    console.error(`[llama-cpp] ✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
