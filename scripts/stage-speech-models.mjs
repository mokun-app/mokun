/**
 * Stage the speech models (text-to-speech, voice activity detection) — the one
 * owner for every product (macOS `bundle-runtime.sh`, Tauri
 * `prepare-backend-sidecar.mjs`). Into `<runtimeDest>/models/speech/<engine>/`:
 *
 *   supertonic/  Supertonic 3 int8 (31 languages) + its OpenRAIL-M LICENSE + NOTICE.txt
 *   kokoro-zh/   Kokoro-82M v1.1-zh int8 (Mandarin) with its lexicons, rule FSTs and dict/
 *   vad/         Silero VAD + its MIT LICENSE
 *
 * Every download is pinned by sha256 and size in scripts/speech-model-pin.json;
 * a mismatch always fails. Archives are cut down to the files the runtime
 * loads (`keep`); `required` entries missing from an archive fail the staging,
 * so a re-packed upstream archive can never ship half a model. Unlike
 * whisper there is no platform fallback for speech, so release stagings are
 * strict: any failure throws.
 *
 * CLI: node scripts/stage-speech-models.mjs --runtime <dir> [--strict] [--check]
 *   --check validates the pin file only (no network).
 */

import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { downloadVerified, sha256File, tarExecutable } from "./stage-python-runtime.mjs";

export const SPEECH_PIN = path.join("scripts", "speech-model-pin.json");
/** Written last into each engine folder: the pinned digests it was staged from. */
const MARKER = ".speech-stage.json";
const HEX64 = /^[0-9a-f]{64}$/;

function globToRegExp(glob) {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*");
  return new RegExp(`^${escaped}$`);
}

/** Does one `keep` entry (`dir/`, `*.ext` or an exact name) select this archive-relative path? */
function entryMatches(entry, relPath) {
  if (entry.endsWith("/")) return relPath.startsWith(entry);
  if (entry.includes("*")) return !relPath.includes("/") && globToRegExp(entry).test(relPath);
  return relPath === entry;
}

/**
 * The archive members to ship, given every file path (relative, '/') of the
 * extracted archive. A `required` entry that selects nothing throws.
 */
export function selectSpeechFiles(listing, keep) {
  const selected = new Set();
  for (const entry of keep.required) {
    const hits = listing.filter((relPath) => entryMatches(entry, relPath));
    if (hits.length === 0) throw new Error(`the archive has no ${entry}`);
    for (const hit of hits) selected.add(hit);
  }
  for (const entry of keep.optional)
    for (const relPath of listing) if (entryMatches(entry, relPath)) selected.add(relPath);
  return [...selected].sort();
}

/** Problems of a pin file, empty when every download carries a url, size and sha256. */
export function speechPinProblems(pin) {
  const problems = [];
  const check = (label, item) => {
    if (typeof item.url !== "string" || !item.url.startsWith("https://"))
      problems.push(`${label}: url is not https`);
    if (!Number.isInteger(item.size) || item.size <= 0) problems.push(`${label}: size missing`);
    if (!HEX64.test(item.sha256 ?? "")) problems.push(`${label}: sha256 is not pinned`);
  };
  for (const [id, engine] of Object.entries(pin.engines ?? {})) {
    if (engine.archive) {
      check(`${id} archive`, engine.archive);
      if (!engine.archive.top) problems.push(`${id} archive: top folder missing`);
      if (engine.keep.required.length === 0) problems.push(`${id}: keep.required is empty`);
    }
    for (const file of engine.files) check(`${id} ${file.name}`, file);
    if (!engine.archive && engine.files.length === 0) problems.push(`${id}: nothing to stage`);
  }
  return problems;
}

function listFiles(dir, prefix = "") {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? listFiles(path.join(dir, entry.name), `${prefix}${entry.name}/`)
      : [`${prefix}${entry.name}`]
  );
}

function assertSize(file, size, label) {
  const actual = statSync(file).size;
  if (actual !== size) throw new Error(`${label} size mismatch: ${actual} ≠ ${size}`);
}

/** The folder is already staged from exactly these pinned bytes. */
function stagedFromPin(dest, stamp) {
  try {
    const marker = JSON.parse(readFileSync(path.join(dest, MARKER), "utf8"));
    return (
      JSON.stringify(marker.stamp) === JSON.stringify(stamp) &&
      marker.files.every((rel) => existsSync(path.join(dest, rel)))
    );
  } catch {
    return false;
  }
}

async function stageEngine({ id, engine, dest, cache, log }) {
  const stamp = [engine.archive?.sha256, ...engine.files.map((file) => file.sha256)];
  if (stagedFromPin(dest, stamp)) return { files: 0, skipped: true };
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  const staged = [];
  const copy = (from, rel) => {
    const out = path.join(dest, ...rel.split("/"));
    mkdirSync(path.dirname(out), { recursive: true });
    copyFileSync(from, out);
    staged.push(rel);
  };

  if (engine.archive) {
    const { url, sha256, size, top } = engine.archive;
    const archive = path.join(cache, path.basename(new URL(url).pathname));
    if (await downloadVerified(url, sha256, archive)) log(`[speech] downloaded ${id} archive`);
    assertSize(archive, size, `${id} archive`);
    const scratch = path.join(cache, `extract-${id}`);
    rmSync(scratch, { recursive: true, force: true });
    mkdirSync(scratch, { recursive: true });
    try {
      execFileSync(tarExecutable(), ["-xjf", archive, "-C", scratch], { stdio: "inherit" });
      const source = path.join(scratch, top);
      if (!existsSync(source)) throw new Error(`${id} archive has no ${top}/ folder`);
      for (const rel of selectSpeechFiles(listFiles(source), engine.keep))
        copy(path.join(source, ...rel.split("/")), rel);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }
  for (const file of engine.files) {
    const cached = path.join(cache, id, file.name);
    mkdirSync(path.dirname(cached), { recursive: true });
    await downloadVerified(file.url, file.sha256, cached);
    assertSize(cached, file.size, `${id} ${file.name}`);
    copy(cached, file.name);
  }
  if (engine.notice) {
    writeFileSync(path.join(dest, "NOTICE.txt"), `${engine.notice.join("\n")}\n`);
    staged.push("NOTICE.txt");
  }
  writeFileSync(path.join(dest, MARKER), `${JSON.stringify({ stamp, files: staged })}\n`);
  return { files: staged.length, skipped: false };
}

/**
 * @returns {Promise<{ staged: boolean, reason?: string, dir?: string, engines?: string[] }>}
 */
export async function stageSpeechModels({
  root,
  runtimeDest,
  strict = false,
  log = console.error
}) {
  const pin = JSON.parse(readFileSync(path.join(root, SPEECH_PIN), "utf8"));
  const problems = speechPinProblems(pin);
  if (problems.length > 0) throw new Error(`speech staging failed: ${problems.join("; ")}`);
  const cache = path.join(root, ".cache", "speech");
  const speechDir = path.join(runtimeDest, "models", "speech");
  mkdirSync(cache, { recursive: true });
  try {
    for (const [id, engine] of Object.entries(pin.engines)) {
      const result = await stageEngine({ id, engine, dest: path.join(speechDir, id), cache, log });
      log(`[speech] ${id}: ${result.skipped ? "already staged" : `${result.files} files`}`);
    }
    return { staged: true, dir: speechDir, engines: Object.keys(pin.engines) };
  } catch (error) {
    const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
    // A digest or size mismatch is never tolerated; a missing network only outside release stagings.
    if (strict || /mismatch|has no /.test(reason))
      throw new Error(`speech staging failed: ${reason}`);
    log(`[speech] WARNING: not staged (${reason}) — read-aloud and talk mode are unavailable`);
    return { staged: false, reason };
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const runtime = args[args.indexOf("--runtime") + 1];
  const fail = (message) => {
    console.error(message);
    process.exit(1);
  };
  if (args.includes("--check")) {
    const problems = speechPinProblems(
      JSON.parse(readFileSync(path.join(root, SPEECH_PIN), "utf8"))
    );
    if (problems.length > 0) fail(problems.join("\n"));
    console.error("[speech] pin file ok");
  } else if (!args.includes("--runtime") || !runtime) {
    fail("usage: stage-speech-models.mjs --runtime <dir> [--strict] [--check]");
  } else {
    stageSpeechModels({
      root,
      runtimeDest: path.resolve(runtime),
      strict: args.includes("--strict")
    }).catch((error) => fail(error instanceof Error ? error.message : String(error)));
  }
}
