import { createHash, randomUUID } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { EvidenceQuery, EvidenceRecord, Requirement } from "./types.js";

const MISSING_FILE_HASH = "missing";

export function hashEvidenceValue(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(value) ?? "undefined")
    .digest("hex");
}

/**
 * Entries kept in the file-hash memo before the oldest is dropped.
 * @provenance cap
 */
const HASH_MEMO_LIMIT = 2000;
/**
 * Files hashed at once.
 * @provenance design
 */
const HASH_CONCURRENCY = 8;
/**
 * A file written this recently can change again inside its timestamp resolution.
 * @provenance design
 */
const HASH_STABLE_AFTER_MS = 2000;

interface HashMemoEntry {
  signature: string;
  hash: Promise<string>;
}

/**
 * Content hash per absolute path, valid while the file's stat signature holds.
 * ctime is part of it (a write always moves it, unlike a restored mtime), and a
 * file still inside the stability window is shared between concurrent callers
 * only, never remembered.
 */
const hashMemo = new Map<string, HashMemoEntry>();

/**
 * A directory subject has no content of its own; reading it fails and would
 * hash as `missing` forever, so a pass over it could never go stale. Its direct
 * entries (name, size, mtime) stand in for it.
 */
async function hashDirectoryListing(absolute: string): Promise<string> {
  try {
    const names = (await readdir(absolute)).sort();
    const rows = await Promise.all(
      names.map(async (name) => {
        try {
          const info = await stat(path.join(absolute, name));
          return `${name}:${info.size}:${info.mtimeMs}`;
        } catch (error) {
          noteSuppressedError("evidence-ledger.hashDirectoryListing", error, "probe");
          return `${name}:gone`;
        }
      })
    );
    return createHash("sha256")
      .update(`dir\0${rows.join("\0")}`)
      .digest("hex");
  } catch (error) {
    noteSuppressedError("evidence-ledger.hashDirectoryListing#list", error, "probe");
    return MISSING_FILE_HASH;
  }
}

async function hashFile(absolute: string): Promise<string> {
  let info;
  try {
    info = await stat(absolute);
  } catch (error) {
    noteSuppressedError("evidence-ledger.hashFile", error, "probe");
    return MISSING_FILE_HASH;
  }
  if (info.isDirectory()) return hashDirectoryListing(absolute);
  const signature = `${info.mtimeMs}:${info.ctimeMs}:${info.size}:${info.ino}`;
  const cached = hashMemo.get(absolute);
  if (cached?.signature === signature) {
    hashMemo.delete(absolute);
    hashMemo.set(absolute, cached);
    return cached.hash;
  }
  const stable = Date.now() - Math.max(info.mtimeMs, info.ctimeMs) >= HASH_STABLE_AFTER_MS;
  const entry: HashMemoEntry = {
    signature,
    hash: readFile(absolute).then(
      (content) => createHash("sha256").update(content).digest("hex"),
      () => MISSING_FILE_HASH
    )
  };
  hashMemo.delete(absolute);
  hashMemo.set(absolute, entry);
  if (hashMemo.size > HASH_MEMO_LIMIT) hashMemo.delete(hashMemo.keys().next().value!);
  void entry.hash.then((hash) => {
    if ((!stable || hash === MISSING_FILE_HASH) && hashMemo.get(absolute) === entry) {
      hashMemo.delete(absolute);
    }
  });
  return entry.hash;
}

export async function hashEvidenceSubjects(
  workspaceRoot: string,
  subjects: readonly string[]
): Promise<Record<string, string>> {
  const ordered = [...new Set(subjects)].sort();
  // A trailing slash or `..` in the root would fail every containment test below.
  const root = path.resolve(workspaceRoot);
  const digests: string[] = [];
  for (let start = 0; start < ordered.length; start += HASH_CONCURRENCY) {
    digests.push(
      ...(await Promise.all(
        ordered.slice(start, start + HASH_CONCURRENCY).map((subject) => {
          const absolute = path.resolve(root, subject);
          const inside = absolute === root || absolute.startsWith(`${root}${path.sep}`);
          return inside ? hashFile(absolute) : Promise.resolve("outside-workspace");
        })
      ))
    );
  }
  return Object.fromEntries(ordered.map((subject, index) => [subject, digests[index]!]));
}

/**
 * Do the record's hashes still match the query — for the QUERIED paths only?
 *
 * Comparing the two hash maps in full would make evidence
 * non-incremental: a record taken over `{A}` could never satisfy a query that
 * had since grown to `{A, B}`, and a record over `{A, B}` would go stale for a
 * query about `A` the moment `B` changed. Since every query is built from
 * `filesModifiedThisSession`, which only grows, ANY write would then
 * invalidate ALL evidence — including evidence about files the write
 * never touched. That a changed file invalidates its own evidence is correct;
 * that it invalidates everyone else's is not.
 *
 * Restricting the comparison to the queried paths gives up no guarantee: the
 * caller still has to cover every queried path (`record.subject.includes`), and
 * each of those paths still has to hash identically.
 */
export function hashesMatchForSubjects(
  recordHashes: Record<string, string>,
  queryHashes: Record<string, string>,
  subject: readonly string[]
): boolean {
  return subject.every((path) => {
    const expected = queryHashes[path];
    return expected !== undefined && recordHashes[path] === expected;
  });
}

/** A clean pass, or a failure that existed before this run (`preexisting`). */
export function recordCountsAsPass(
  record: Pick<EvidenceRecord, "outcome" | "preexisting">
): boolean {
  return record.outcome === "pass" || (record.outcome === "partial" && record.preexisting === true);
}

export class EvidenceLedger {
  private readonly records: EvidenceRecord[] = [];

  append(
    record: Omit<EvidenceRecord, "id" | "at"> & Partial<Pick<EvidenceRecord, "id" | "at">>
  ): EvidenceRecord {
    const saved: EvidenceRecord = {
      ...record,
      id: record.id ?? randomUUID(),
      at: record.at ?? Date.now(),
      subject: [...new Set(record.subject)].sort(),
      identity: { ...record.identity, subjectHashes: { ...record.identity.subjectHashes } }
    };
    this.records.push(saved);
    return saved;
  }

  all(): readonly EvidenceRecord[] {
    return this.records;
  }

  clear(): void {
    this.records.length = 0;
  }

  /** Records from an earlier run: its write epochs mean nothing here, so the call is dropped. */
  hydrate(records: readonly EvidenceRecord[]): void {
    this.clear();
    for (const record of records) {
      const kept = { ...record };
      delete kept.call;
      this.append(kept);
    }
  }

  hasFreshPass(query: EvidenceQuery): boolean {
    return this.hasFresh(query, recordCountsAsPass);
  }

  /** The check was red on exactly this tree. */
  hasFreshFailure(query: EvidenceQuery): boolean {
    return this.hasFresh(query, (record) => record.outcome === "fail");
  }

  private hasFresh(query: EvidenceQuery, counts: (record: EvidenceRecord) => boolean): boolean {
    const subject = [...new Set(query.subject)].sort();
    return this.records.some((record) => {
      if (!counts(record) || !query.checkIds.includes(record.checkId)) return false;
      if (!subject.every((path) => record.subject.includes(path))) return false;
      if (record.identity.epoch !== query.identity.epoch) return false;
      if (
        !hashesMatchForSubjects(
          record.identity.subjectHashes,
          query.identity.subjectHashes,
          subject
        )
      ) {
        return false;
      }
      if (record.identity.checkArgsHash !== query.identity.checkArgsHash) return false;
      if (record.identity.ttl && record.at + record.identity.ttl < (query.now ?? Date.now()))
        return false;
      return true;
    });
  }

  isRequirementSatisfied(requirement: Requirement, identity: EvidenceQuery["identity"]): boolean {
    return this.hasFreshPass({
      checkIds: requirement.checkRefs,
      subject: requirement.subject,
      identity
    });
  }
}
