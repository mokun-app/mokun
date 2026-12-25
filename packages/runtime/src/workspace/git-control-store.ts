/**
 * Where the accepted git control fingerprint survives a runtime restart.
 *
 * The file lives in Mokun's global config dir, which the sandboxed shell
 * cannot write (the same reason as the other trust stores), so what a
 * background process planted while Mokun was closed still differs from what
 * the user accepted. Without a configured store the tripwire keeps its state
 * in memory only.
 */

import { readFileSync } from "node:fs";
import path from "node:path";

import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import type { GitControlSnapshot } from "./git-control-fingerprint.js";

export interface GitControlStore {
  load: (repository: string) => GitControlSnapshot | undefined;
  save: (repository: string, snapshot: GitControlSnapshot) => void;
}

const STORE_FILE = "git-control-accepted.json";
/**
 * Repositories whose accepted snapshot is kept; the oldest are dropped.
 * @provenance cap
 */
const MAX_REPOSITORIES = 200;

type Records = Record<string, unknown>;

function readRecords(file: string): Records {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    return isRecord(parsed) && isRecord(parsed["repositories"]) ? parsed["repositories"] : {};
  } catch (error) {
    noteSuppressedError("git-control-store.read", error, "probe");
    return {};
  }
}

function stringRecord(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRecord(value)) return out;
  for (const [key, entry] of Object.entries(value)) if (typeof entry === "string") out[key] = entry;
  return out;
}

function toSnapshot(record: unknown): GitControlSnapshot | undefined {
  if (!isRecord(record) || !isRecord(record["files"])) return undefined;
  const settings = new Map<string, ReadonlyMap<string, string>>();
  if (isRecord(record["settings"])) {
    for (const [label, values] of Object.entries(record["settings"])) {
      settings.set(label, new Map(Object.entries(stringRecord(values))));
    }
  }
  return {
    files: new Map(Object.entries(stringRecord(record["files"]))),
    filterDrivers: [],
    settings,
    listed: record["listed"] === true,
    watched: []
  };
}

function fromSnapshot(snapshot: GitControlSnapshot): Records {
  return {
    files: Object.fromEntries(snapshot.files),
    settings: Object.fromEntries(
      [...snapshot.settings].map(([label, values]) => [label, Object.fromEntries(values)])
    ),
    listed: snapshot.listed
  };
}

/** A store in `directory`; reads and writes never throw. */
export function createGitControlFileStore(directory: string): GitControlStore {
  const file = path.join(directory, STORE_FILE);
  return {
    load: (repository) => toSnapshot(readRecords(file)[repository]),
    save: (repository, snapshot) => {
      try {
        const records = readRecords(file);
        delete records[repository];
        records[repository] = fromSnapshot(snapshot);
        for (const stale of Object.keys(records).slice(0, -MAX_REPOSITORIES)) delete records[stale];
        writeFileAtomic(file, JSON.stringify({ version: 1, repositories: records }), {
          mode: 0o600
        });
      } catch (error) {
        noteSuppressedError("git-control-store.save", error, "best-effort");
      }
    }
  };
}
