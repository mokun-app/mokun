/**
 * Shared persistence kit for `.mokun/*` JSON stores.
 *
 * One place for the storage discipline every store needs:
 * - atomic write (temp + rename, via {@link writeFileAtomic}) so readers never
 *   observe a half-written file;
 * - an explicit `schemaVersion` with an up-migration hook and a documented
 *   downgrade rule (a newer on-disk version is read best-effort, never
 *   clobbered by an older binary);
 * - corruption quarantine — an unparseable file is renamed to
 *   `<name>.corrupt-<ts>` and the store re-initializes from defaults instead of
 *   crash-looping.
 *
 * This is deliberately small and dependency-free so leases, the Workplan, the
 * evidence ledger, and future stores can all share it rather than re-rolling
 * read/parse/quarantine logic.
 */

import { existsSync, readFileSync, renameSync } from "node:fs";

import { writeFileAtomic } from "./atomic-write.js";

/** Every persisted document carries its schema version as the first field. */
export interface VersionedDoc {
  schemaVersion: number;
}

export interface JsonStoreOptions<T extends VersionedDoc> {
  /** Absolute path to the JSON file. */
  path: string;
  /** The schema version this binary writes. */
  schemaVersion: number;
  /** Produce a fresh document (used on first run, corruption, or unrecoverable version skew). */
  defaults: () => T;
  /**
   * Upgrade an older on-disk document to the current schema. Called only when
   * the persisted `schemaVersion` is *below* the current one. Return `undefined`
   * to fall back to {@link defaults}.
   */
  migrate?: (raw: unknown, fromVersion: number) => T | undefined;
  /** Optional structured logger; defaults to console.error under a `[json-store]` tag. */
  onWarn?: (message: string) => void;
}

export interface JsonStoreReadResult<T extends VersionedDoc> {
  doc: T;
  /** How the document was obtained — useful for callers deciding whether to persist. */
  source: "loaded" | "migrated" | "defaulted" | "quarantined" | "downgraded";
}

function warn(opts: Pick<JsonStoreOptions<VersionedDoc>, "onWarn">, message: string): void {
  if (opts.onWarn) opts.onWarn(message);
  else console.error(`[json-store] ${message}`);
}

/**
 * Move a corrupt file aside so the next boot starts clean. Best-effort: if the
 * rename fails (e.g. permissions) we simply proceed with defaults.
 */
export function quarantineFile(path: string, onWarn?: (m: string) => void): string | undefined {
  const target = `${path}.corrupt-${Date.now()}`;
  try {
    renameSync(path, target);
    return target;
  } catch (error) {
    if (onWarn) onWarn(`failed to quarantine ${path}: ${String(error)}`);
    return undefined;
  }
}

/**
 * Read a versioned JSON store, applying migration, quarantine, and downgrade
 * rules. Never throws — callers always receive a usable document.
 */
export function readJsonStore<T extends VersionedDoc>(
  opts: JsonStoreOptions<T>
): JsonStoreReadResult<T> {
  if (!existsSync(opts.path)) {
    return { doc: opts.defaults(), source: "defaulted" };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(opts.path, "utf8"));
  } catch {
    const moved = quarantineFile(opts.path, (m) => warn(opts, m));
    warn(opts, `unparseable ${opts.path}${moved ? ` → ${moved}` : ""}; re-initialized`);
    return { doc: opts.defaults(), source: "quarantined" };
  }

  const version =
    raw && typeof raw === "object" && typeof (raw as VersionedDoc).schemaVersion === "number"
      ? (raw as VersionedDoc).schemaVersion
      : 0;

  if (version === opts.schemaVersion) {
    return { doc: raw as T, source: "loaded" };
  }

  if (version > opts.schemaVersion) {
    // Downgrade rule: a file written by a newer binary is read best-effort and
    // never overwritten with a lossy older shape. The caller should treat it as
    // read-only (avoid persisting) to protect the newer binary's data.
    warn(
      opts,
      `${opts.path} is schemaVersion ${version} > supported ${opts.schemaVersion}; reading read-only`
    );
    return { doc: raw as T, source: "downgraded" };
  }

  // version < current — attempt an up-migration.
  if (opts.migrate) {
    try {
      const migrated = opts.migrate(raw, version);
      if (migrated) {
        migrated.schemaVersion = opts.schemaVersion;
        return { doc: migrated, source: "migrated" };
      }
    } catch (error) {
      warn(opts, `migration of ${opts.path} failed: ${String(error)}`);
    }
  }
  warn(opts, `${opts.path} at schemaVersion ${version} could not be migrated; re-initialized`);
  return { doc: opts.defaults(), source: "defaulted" };
}

/** Persist a versioned document atomically, stamping the current schema version. */
export function writeJsonStore<T extends VersionedDoc>(
  path: string,
  schemaVersion: number,
  doc: T
): void {
  writeFileAtomic(path, JSON.stringify({ ...doc, schemaVersion }, null, 2));
}

/**
 * Cap an append-only log to its most recent `max` entries. Append-only stores
 * (evidence, traces) grow unbounded otherwise; callers apply this before
 * persisting so retention lives in one place.
 */
export function capLog<T>(entries: readonly T[], max: number): T[] {
  if (max <= 0) return [];
  return entries.length <= max ? [...entries] : entries.slice(entries.length - max);
}
