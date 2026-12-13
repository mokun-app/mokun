import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import { mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fsyncDir, fsyncDirSync } from "./atomic-write.js";
import { unknownErrorMessage, noteSuppressedError } from "./unknown-error.js";

/** Shared versioned persistence. Atomic replacement is not a cross-process transaction. */
export interface VersionedReadOptions<T> {
  schemaVersion: number;
  validate: (data: unknown) => data is T;
  /** Receives the full older envelope; null rejects an unsupported migration. */
  migrate?: (payload: Record<string, unknown>, fromVersion: number) => T | null;
  /** Explicit domain validator for pre-envelope data. Never inferred from a missing version. */
  legacy?: (payload: unknown) => payload is T;
  /** Optional domain version inside the envelope (e.g. a workplan). */
  dataSchemaVersion?: number;
}

export type VersionedReadOutcome<T> =
  | { state: "missing" }
  | { state: "ok"; data: T }
  | { state: "incompatible"; reason: "newer-schema" | "unsupported-legacy" }
  | { state: "corrupt" }
  | { state: "io"; cause: unknown };

export class VersionedStoreIoError extends Error {
  constructor(cause: unknown) {
    super(unknownErrorMessage(cause), { cause });
    this.name = "VersionedStoreIoError";
  }
}

const asyncWriteQueues = new Map<string, Promise<void>>();
const isMissing = (error: unknown): boolean =>
  error instanceof Error && "code" in error && error.code === "ENOENT";
const validVersion = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function decode<T>(raw: string, options: VersionedReadOptions<T>): VersionedReadOutcome<T> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { state: "corrupt" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { state: "corrupt" };
  const payload = parsed as Record<string, unknown>;
  if (!("schemaVersion" in payload) && options.legacy?.(payload))
    return { state: "ok", data: payload };
  if (!validVersion(payload.schemaVersion)) return { state: "corrupt" };
  if (payload.schemaVersion > options.schemaVersion)
    return { state: "incompatible", reason: "newer-schema" };
  if (
    options.dataSchemaVersion !== undefined &&
    payload.data &&
    typeof payload.data === "object" &&
    "schemaVersion" in payload.data
  ) {
    const version = payload.data.schemaVersion;
    if (!validVersion(version)) return { state: "corrupt" };
    if (version > options.dataSchemaVersion)
      return { state: "incompatible", reason: "newer-schema" };
  }
  if (payload.schemaVersion < options.schemaVersion) {
    const data = options.migrate?.(payload, payload.schemaVersion);
    return data != null && options.validate(data)
      ? { state: "ok", data }
      : { state: "incompatible", reason: "unsupported-legacy" };
  }
  return "data" in payload && options.validate(payload.data)
    ? { state: "ok", data: payload.data }
    : { state: "corrupt" };
}

export async function readVersionedStoreOutcome<T>(
  filePath: string,
  options: VersionedReadOptions<T>
): Promise<VersionedReadOutcome<T>> {
  let raw: string;
  try {
    raw = await readFile(filePath, "utf8");
  } catch (cause) {
    return isMissing(cause) ? { state: "missing" } : { state: "io", cause };
  }
  return decode(raw, options);
}

export function readVersionedStoreOutcomeSync<T>(
  filePath: string,
  options: VersionedReadOptions<T>
): VersionedReadOutcome<T> {
  let raw: string;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch (cause) {
    return isMissing(cause) ? { state: "missing" } : { state: "io", cause };
  }
  return decode(raw, options);
}

function nullableData<T>(outcome: VersionedReadOutcome<T>): T | null {
  switch (outcome.state) {
    case "ok":
      return outcome.data;
    case "missing":
    case "corrupt":
      return null;
    case "io":
      throw new VersionedStoreIoError(outcome.cause);
    case "incompatible":
      throw new VersionedStoreIoError(`incompatible store: ${outcome.reason}`);
  }
}

/** null means missing or successfully quarantined, never incompatible or unreadable. */
export async function readVersionedStore<T>(
  filePath: string,
  options: VersionedReadOptions<T>
): Promise<T | null> {
  const outcome = await readVersionedStoreOutcome(filePath, options);
  if (outcome.state === "corrupt") await rename(filePath, `${filePath}.corrupt-${randomUUID()}`);
  return nullableData(outcome);
}

export function readVersionedStoreSync<T>(
  filePath: string,
  options: VersionedReadOptions<T>
): T | null {
  const outcome = readVersionedStoreOutcomeSync(filePath, options);
  if (outcome.state === "corrupt") renameSync(filePath, `${filePath}.corrupt-${randomUUID()}`);
  return nullableData(outcome);
}

function assertWritable<T>(
  raw: string | undefined,
  schemaVersion: number,
  options?: Omit<VersionedReadOptions<T>, "schemaVersion">
): void {
  if (!validVersion(schemaVersion)) throw new VersionedStoreIoError("invalid schemaVersion");
  if (raw === undefined) return;
  const outcome = decode(raw, {
    schemaVersion,
    validate: (_value): _value is T => true,
    ...options
  });
  if (outcome.state === "ok") return;
  const reason = outcome.state === "incompatible" ? outcome.reason : outcome.state;
  throw new VersionedStoreIoError(`refusing to overwrite store: ${reason}`);
}

/**
 * FIFO per resolved lexical path, with the same frozen path used for all I/O.
 * Symlink/case aliases and foreign processes need caller-level ownership.
 * Sync writes fail while an async write for that path is pending.
 */
export async function writeVersionedStore<T>(
  filePath: string,
  schemaVersion: number,
  data: T,
  options?: Omit<VersionedReadOptions<T>, "schemaVersion">
): Promise<void> {
  const target = path.resolve(filePath);
  const serialized = `${JSON.stringify({ schemaVersion, data }, null, 2)}\n`;
  const previous = asyncWriteQueues.get(target) ?? Promise.resolve();
  const current = previous
    .catch((error: unknown) => {
      noteSuppressedError("storage-kit.writeVersionedStore", error, "probe");
      return undefined;
    })
    .then(async () => {
      let raw: string | undefined;
      try {
        raw = await readFile(target, "utf8");
      } catch (error) {
        if (!isMissing(error)) throw error;
      }
      assertWritable(raw, schemaVersion, options);
      if (raw === serialized) return;
      await mkdir(path.dirname(target), { recursive: true });
      const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`;
      let handle;
      try {
        handle = await open(temporary, "wx", 0o600);
        await handle.writeFile(serialized, "utf8");
        await handle.sync();
        await handle.close();
        handle = undefined;
        await rename(temporary, target);
        await fsyncDir(path.dirname(target));
      } catch (error) {
        if (handle)
          await handle.close().catch((error: unknown) => {
            noteSuppressedError("storage-kit.writeVersionedStore-2", error, "best-effort");
            return undefined;
          });
        await unlink(temporary).catch((error: unknown) => {
          noteSuppressedError("storage-kit.writeVersionedStore-3", error, "best-effort");
          return undefined;
        });
        throw error;
      }
    });
  asyncWriteQueues.set(target, current);
  try {
    await current;
  } finally {
    if (asyncWriteQueues.get(target) === current) asyncWriteQueues.delete(target);
  }
}

export function writeVersionedStoreSync<T>(
  filePath: string,
  schemaVersion: number,
  data: T,
  options?: Omit<VersionedReadOptions<T>, "schemaVersion">
): void {
  const target = path.resolve(filePath);
  if (asyncWriteQueues.has(target))
    throw new VersionedStoreIoError("async write pending for store");
  const serialized = `${JSON.stringify({ schemaVersion, data }, null, 2)}\n`;
  let raw: string | undefined;
  try {
    raw = readFileSync(target, "utf8");
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  assertWritable(raw, schemaVersion, options);
  if (raw === serialized) return;
  mkdirSync(path.dirname(target), { recursive: true });
  const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, serialized, { encoding: "utf8", mode: 0o600, flag: "wx" });
    const fd = openSync(temporary, "r+");
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temporary, target);
    fsyncDirSync(path.dirname(target));
  } catch (error) {
    try {
      unlinkSync(temporary);
    } catch (cleanupError) {
      if (!isMissing(cleanupError))
        throw new AggregateError([error, cleanupError], "store write and temporary cleanup failed");
    }
    throw error;
  }
}
