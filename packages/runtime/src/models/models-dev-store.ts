/**
 * The files Mokun reads from models.dev: fetched at most once per window,
 * kept in memory and on disk, so a restart asks nobody and an offline start
 * still has the last answer. A failed refresh keeps the last good file and
 * waits before it tries again.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { writeFileAtomicAsync } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { asRecord } from "../utils/unknown-record.js";

export interface ModelsDevFileOptions {
  url?: string;
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
  ttlMs?: number;
  timeoutMs?: number;
  now?: () => number;
}

export interface ModelsDevFile {
  /** The live file, or the last good one when the refresh failed. */
  body?: unknown;
  /** False when no live answer backs `body`. */
  live: boolean;
  /** When a failed refresh may be tried again. */
  retryAt: number;
}

/** Providers add models within a day; several looks a day find them. */
export const MODELS_DEV_TTL_MS = 6 * 60 * 60 * 1_000; // @provenance design
const DEFAULT_TIMEOUT_MS = 2_500; // @provenance cap
const FAILURE_RETRY_MS = 30_000; // @provenance design
const MAX_URL_LENGTH = 2_048; // @provenance cap

type FileEntry = {
  good?: { body: unknown; expiresAt: number };
  retryAt: number;
  inflight?: Promise<unknown>;
};

const files = new Map<string, FileEntry>();
let storeDir: string | undefined;

/** Keep fetched files in `dir`. Without it (tests, one-off tools) they stay in memory. */
export function configureModelsDevStore(dir: string | undefined): void {
  storeDir = dir;
  files.clear();
}

export function resetModelsDevStore(): void {
  files.clear();
}

function storedPath(url: string): string | undefined {
  return storeDir && path.join(storeDir, path.basename(new URL(url).pathname));
}

function readStored(url: string): FileEntry["good"] {
  const file = storedPath(url);
  if (!file || !existsSync(file)) return undefined;
  try {
    const body: unknown = JSON.parse(readFileSync(file, "utf8"));
    return asRecord(body)
      ? { body, expiresAt: statSync(file).mtimeMs + MODELS_DEV_TTL_MS }
      : undefined;
  } catch (error) {
    noteSuppressedError("models-dev-store.readStored", error, "probe");
    return undefined;
  }
}

function entryFor(url: string): FileEntry {
  let entry = files.get(url);
  if (!entry) {
    const good = readStored(url);
    entry = { retryAt: 0, ...(good ? { good } : {}) };
    files.set(url, entry);
  }
  return entry;
}

function isAllowedUrl(url: string): boolean {
  if (!url || url.length > MAX_URL_LENGTH || !URL.canParse(url)) return false;
  const { protocol, hostname } = new URL(url);
  return protocol === "https:" || hostname === "localhost" || hostname === "127.0.0.1";
}

async function fetchFile(url: string, options: ModelsDevFileOptions): Promise<unknown> {
  const controller = new AbortController();
  const timeoutMs = Math.max(100, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();
  try {
    const response = await (options.fetchImpl ?? fetch)(url, {
      signal: controller.signal,
      headers: { accept: "application/json" }
    });
    if (!response.ok) return undefined;
    const body: unknown = await response.json();
    return Object.values(asRecord(body) ?? {}).some(asRecord) ? body : undefined;
  } catch (error) {
    noteSuppressedError("models-dev-store.fetchFile", error, "probe");
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

function persist(url: string, body: unknown): void {
  const file = storedPath(url);
  if (!file) return;
  writeFileAtomicAsync(file, JSON.stringify(body), { durable: false }).catch((error: unknown) =>
    noteSuppressedError("models-dev-store.persist", error, "best-effort")
  );
}

/** The last good file without asking the network, whatever its age. */
export function lastModelsDevFile(url: string): unknown {
  return entryFor(url).good?.body;
}

export async function loadModelsDevFile(
  url: string,
  options: ModelsDevFileOptions = {}
): Promise<ModelsDevFile> {
  if (!isAllowedUrl(url)) return { live: false, retryAt: 0 };
  const now = options.now ?? Date.now;
  const entry = entryFor(url);
  const last = (): ModelsDevFile => ({
    ...(entry.good ? { body: entry.good.body } : {}),
    live: false,
    retryAt: entry.retryAt
  });
  if (entry.good && entry.good.expiresAt > now()) {
    return { body: entry.good.body, live: true, retryAt: 0 };
  }
  if (entry.inflight) {
    const body = await entry.inflight;
    return body === undefined ? last() : { body, live: true, retryAt: 0 };
  }
  if (entry.retryAt > now()) return last();

  const request = fetchFile(url, options);
  entry.inflight = request;
  const body = await request;
  delete entry.inflight;
  if (body === undefined) {
    entry.retryAt = now() + FAILURE_RETRY_MS;
    return last();
  }
  entry.good = { body, expiresAt: now() + Math.max(1_000, options.ttlMs ?? MODELS_DEV_TTL_MS) };
  entry.retryAt = 0;
  persist(url, body);
  return { body, live: true, retryAt: 0 };
}
