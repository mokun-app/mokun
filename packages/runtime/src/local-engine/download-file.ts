/**
 * Fetches one large file: continued where it stopped, checked against its
 * SHA-256, and only then given its name. Until that moment it is `<name>.part`,
 * which no reader takes for a model.
 */

import { createHash, type Hash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, rename, rm, stat, type FileHandle } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import type { ReadableStream as WebReadableStream } from "node:stream/web";

import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import type { HubFetch } from "./hub-library.js";

export const PART_SUFFIX = ".part";

/** A connection that sends nothing for this long is replaced by a new one.
 * @provenance design */
const STALL_MS = 60_000;
/** Connections in a row that bring nothing before the download gives up.
 * @provenance design */
const EMPTY_ATTEMPTS = 5;
/** First pause between two attempts; it doubles.
 * @provenance design */
const RETRY_MS = 1_000;

export type DownloadFailureCode =
  "disk-full" | "folder-unavailable" | "damaged" | "gated" | "gone" | "unreachable";

export class DownloadError extends Error {
  constructor(
    readonly code: DownloadFailureCode,
    message: string
  ) {
    super(message);
    this.name = "DownloadError";
  }
}

export interface FileDownload {
  url: string;
  target: string;
  size: number;
  /** Absent for the few files the hub states none for; then the size decides. */
  sha256?: string;
}

export interface DownloadOptions {
  fetch?: HubFetch;
  signal: AbortSignal;
  /** Bytes of the file that are here, after each piece. */
  onProgress?: (bytes: number) => void;
  /** Test seam: a shorter pause between attempts. */
  retryMs?: number;
  /** Test seam: a shorter patience. */
  stallMs?: number;
}

const DISK_FULL: ReadonlySet<unknown> = new Set(["ENOSPC", "EDQUOT"]);
const NO_FOLDER: ReadonlySet<unknown> = new Set([
  "ENOENT",
  "ENOTDIR",
  "EACCES",
  "EPERM",
  "EROFS",
  "EIO",
  "ENXIO",
  "ENODEV"
]);

/** What a failure to write means; undefined when it was not the disk. */
export function diskFailure(error: unknown): DownloadError | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  const message = unknownErrorMessage(error);
  if (DISK_FULL.has(code)) return new DownloadError("disk-full", message);
  return NO_FOLDER.has(code) ? new DownloadError("folder-unavailable", message) : undefined;
}

export async function sizeOf(file: string): Promise<number | undefined> {
  try {
    return (await stat(file)).size;
  } catch (error) {
    noteSuppressedError("download-file.size", error, "probe");
    return undefined;
  }
}

export async function hashInto(hash: Hash, file: string, signal: AbortSignal): Promise<void> {
  for await (const chunk of createReadStream(file, { signal })) hash.update(chunk as Buffer);
}

function refusal(status: number): DownloadError | undefined {
  if (status === 401 || status === 403) return new DownloadError("gated", `answered ${status}`);
  if (status === 404 || status === 410) return new DownloadError("gone", `answered ${status}`);
  return undefined;
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });

/** The file as far as it is here: its open handle, length and running hash. */
class Part {
  bytes = 0;
  private hash = createHash("sha256");

  private constructor(
    private readonly handle: FileHandle,
    readonly file: string
  ) {}

  static async open(file: string, size: number, signal: AbortSignal): Promise<Part> {
    const present = (await sizeOf(file)) ?? 0;
    if (present > size) await rm(file, { force: true });
    const part = new Part(await open(file, "a"), file);
    if (present > 0 && present <= size) {
      await hashInto(part.hash, file, signal);
      part.bytes = present;
    }
    return part;
  }

  async write(chunk: Uint8Array): Promise<void> {
    await this.handle.appendFile(chunk);
    this.hash.update(chunk);
    this.bytes += chunk.byteLength;
  }

  async startOver(): Promise<void> {
    await this.handle.truncate(0);
    this.hash = createHash("sha256");
    this.bytes = 0;
  }

  digest(): string {
    return this.hash.digest("hex");
  }

  async close(): Promise<void> {
    await this.handle.close();
  }

  async flush(): Promise<void> {
    await this.handle.sync();
  }
}

/** One connection's worth of the file. */
async function fetchInto(part: Part, file: FileDownload, options: DownloadOptions): Promise<void> {
  const stalled = new AbortController();
  const signal = AbortSignal.any([options.signal, stalled.signal]);
  const stallMs = options.stallMs ?? STALL_MS;
  let watchdog = setTimeout(() => stalled.abort(), stallMs);
  try {
    const response = await (options.fetch ?? fetch)(file.url, {
      signal,
      headers: part.bytes > 0 ? { range: `bytes=${part.bytes}-` } : {}
    });
    const refused = refusal(response.status);
    if (refused || !response.ok || !response.body) {
      await response.body?.cancel();
      throw refused ?? new Error(`answered ${response.status}`);
    }
    // A server that ignores the range sends the file from its start.
    if (part.bytes > 0 && response.status !== 206) await part.startOver();
    const body = Readable.fromWeb(response.body as WebReadableStream<Uint8Array>);
    for await (const chunk of body as AsyncIterable<Uint8Array>) {
      clearTimeout(watchdog);
      if (part.bytes + chunk.byteLength > file.size) {
        await part.startOver();
        throw new DownloadError("damaged", "longer than announced");
      }
      await part.write(chunk);
      options.onProgress?.(part.bytes);
      watchdog = setTimeout(() => stalled.abort(), stallMs);
    }
  } finally {
    clearTimeout(watchdog);
  }
}

/** Connects until the file is whole. A dropped connection is normal in a download of an hour. */
async function fill(part: Part, file: FileDownload, options: DownloadOptions): Promise<void> {
  let empty = 0;
  while (part.bytes < file.size) {
    options.signal.throwIfAborted();
    const before = part.bytes;
    try {
      await fetchInto(part, file, options);
    } catch (error) {
      options.signal.throwIfAborted();
      if (error instanceof DownloadError) throw error;
      const disk = diskFailure(error);
      if (disk) throw disk;
      noteSuppressedError("download-file.attempt", error, "best-effort");
    }
    if (part.bytes > before) {
      empty = 0;
      continue;
    }
    empty += 1;
    if (empty >= EMPTY_ATTEMPTS) throw new DownloadError("unreachable", "no data arrives");
    await pause((options.retryMs ?? RETRY_MS) * 2 ** (empty - 1), options.signal);
  }
}

/** Leaves the finished file at `target`; on any end before that, what arrived stays for the next try. */
export async function downloadFile(file: FileDownload, options: DownloadOptions): Promise<void> {
  const partFile = `${file.target}${PART_SUFFIX}`;
  let part: Part | undefined;
  try {
    await mkdir(path.dirname(file.target), { recursive: true });
    part = await Part.open(partFile, file.size, options.signal);
    options.onProgress?.(part.bytes);
    await fill(part, file, options);
    await part.flush();
    const digest = part.digest();
    await part.close();
    part = undefined;
    if (file.sha256 && digest !== file.sha256) {
      await rm(partFile, { force: true });
      throw new DownloadError("damaged", "the file does not match its checksum");
    }
    await rename(partFile, file.target);
  } catch (error) {
    options.signal.throwIfAborted();
    if (error instanceof DownloadError) throw error;
    throw diskFailure(error) ?? error;
  } finally {
    await part?.close();
  }
}
