/**
 * What a model on Hugging Face would need here, before it is downloaded. The
 * engine's estimator reads only the start of a file, so the start is fetched
 * into an empty file of the real size and measured like a downloaded one.
 */

import { execFile } from "node:child_process";
import { open, rm } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { promisify } from "node:util";

import { makeHostStagingDir } from "../platform/host-staging.js";
import {
  ggufHeaderLength,
  glanceAtGguf,
  parseGgufHeader,
  type GgufGlance,
  type GgufHeader
} from "./gguf-header.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { GgufFile, GgufVersion } from "./gguf-files.js";
import { HubError, hubErrorOf, hubFileUrl, type HubFetch } from "./hub-library.js";
import { measureMemoryLine } from "./memory-measure.js";
import { AUTOMATIC_CONTEXT_TOKENS, type MemoryLine } from "./memory-plan.js";

/** The header of a model with a large vocabulary is 6 to 16 MB; past this it is not one.
 * @provenance cap */
const MAX_START_BYTES = 64 * 1024 * 1024;
/** What a model is stands in the first kilobytes, before its vocabulary.
 * @provenance measured */
const GLANCE_BYTES = 64 * 1024;
/** The header is looked for each time this much more has arrived; looking takes milliseconds.
 * @provenance design */
const LOOK_STEP_BYTES = 1024 * 1024;

export interface MeasuredVersion {
  header: GgufHeader;
  line: MemoryLine;
}

export interface HubMeasureOptions {
  fetch?: HubFetch;
  signal?: AbortSignal;
}

async function fetchStart(
  url: string,
  bytes: number,
  options: HubMeasureOptions
): Promise<AsyncIterable<Uint8Array>> {
  const response = await (options.fetch ?? fetch)(url, {
    headers: { range: `bytes=0-${bytes - 1}` },
    ...(options.signal ? { signal: options.signal } : {})
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw response.ok
      ? new HubError("unreachable", "The file is empty")
      : hubErrorOf(response.status);
  }
  return Readable.fromWeb(response.body as never);
}

/** What the first bytes of a version tell; null when they are not a model's. */
export async function glanceAtHubVersion(
  repo: string,
  commit: string,
  version: GgufVersion,
  options: HubMeasureOptions = {}
): Promise<GgufGlance | null> {
  const url = hubFileUrl(repo, commit, version.files[0]!.path);
  const chunks: Uint8Array[] = [];
  let length = 0;
  for await (const chunk of await fetchStart(url, GLANCE_BYTES, options)) {
    chunks.push(chunk);
    length += chunk.byteLength;
    if (length >= GLANCE_BYTES) break;
  }
  return glanceAtGguf(Buffer.concat(chunks));
}

/** Reads a file from its start until its header is complete, in one request. */
async function fetchHeader(url: string, options: HubMeasureOptions): Promise<Buffer | null> {
  const body = await fetchStart(url, MAX_START_BYTES, options);
  const chunks: Uint8Array[] = [];
  let length = 0;
  let look = LOOK_STEP_BYTES;
  // Leaving the loop ends the request.
  for await (const chunk of body) {
    chunks.push(chunk);
    length += chunk.byteLength;
    if (length < look) continue;
    look = length + LOOK_STEP_BYTES;
    const end = ggufHeaderLength(Buffer.concat(chunks));
    if (end !== "short") return end === null ? null : Buffer.concat(chunks).subarray(0, end);
  }
  const bytes = Buffer.concat(chunks);
  const end = ggufHeaderLength(bytes);
  return typeof end === "number" ? bytes.subarray(0, end) : null;
}

/** NTFS would set the whole size aside otherwise. */
async function markSparse(target: string): Promise<void> {
  try {
    await promisify(execFile)("fsutil", ["sparse", "setflag", target], { windowsHide: true });
  } catch (error) {
    noteSuppressedError("hub-measure.sparse", error, "best-effort");
  }
}

/** An empty file of the size, with the start written: it takes no more room than the start. */
async function writeStart(target: string, start: Buffer, size: number): Promise<void> {
  const handle = await open(target, "wx");
  try {
    await handle.write(start, 0, start.length, 0);
    if (process.platform === "win32") await markSparse(target);
    await handle.truncate(size);
  } finally {
    await handle.close();
  }
}

const measured = new Map<string, MeasuredVersion | null>();

/** Header and need of a version, fetched once; null when the engine cannot run it. */
export async function measureHubVersion(
  repo: string,
  commit: string,
  version: GgufVersion,
  options: HubMeasureOptions = {}
): Promise<MeasuredVersion | null> {
  const key = `${repo}@${commit}:${version.label}`;
  const known = measured.get(key);
  if (known !== undefined) return known;
  const answer = await measureOnce(repo, commit, version, options);
  measured.set(key, answer);
  return answer;
}

async function measureOnce(
  repo: string,
  commit: string,
  version: GgufVersion,
  options: HubMeasureOptions
): Promise<MeasuredVersion | null> {
  const dir = await makeHostStagingDir("measure-");
  const place = (file: GgufFile) => path.join(dir, path.win32.basename(file.path));
  try {
    const starts = await Promise.all(
      version.files.map((file) => fetchHeader(hubFileUrl(repo, commit, file.path), options))
    );
    const header = starts[0] ? parseGgufHeader(starts[0]) : null;
    if (!header || header === "short" || starts.includes(null)) return null;
    for (const [index, file] of version.files.entries()) {
      await writeStart(place(file), starts[index]!, file.size);
    }
    const line = await measureMemoryLine({
      files: version.files.map(place),
      trainedTokens: header.contextTokens ?? AUTOMATIC_CONTEXT_TOKENS,
      expertShare: header.expertShare
    });
    return line ? { header, line } : null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
