/**
 * What the engine's estimator said about the files on this computer, kept on
 * disk: it takes most of a second per model, and the answer for one file never
 * changes. Two processes may write; a lost entry costs one more estimate.
 */

import { rmSync, statSync } from "node:fs";
import path from "node:path";

import { getGlobalConfigDirFromEnv } from "@mokun/core";

import { readVersionedStoreOutcomeSync, writeVersionedStore } from "../utils/storage-kit.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { asRecord } from "../utils/unknown-record.js";
import type { MemoryLine } from "./memory-plan.js";

/** @provenance contract */
const SCHEMA_VERSION = 1;
/** More ways to open a model than one computer holds; the oldest go first.
 * @provenance cap */
const MAX_LINES = 500;

type Lines = Record<string, MemoryLine>;

const NEED = ["modelMiB", "contextMiB", "computeMiB"];
const LINE = ["shortTokens", "longTokens", "tableMiB", "readMiB"];

const holdsNumbers = (value: unknown, names: readonly string[]): boolean => {
  const record = asRecord(value);
  return !!record && names.every((name) => typeof record[name] === "number");
};

const isLines = (value: unknown): value is Lines => {
  const lines = asRecord(value);
  return (
    !!lines &&
    Object.values(lines).every(
      (line) =>
        holdsNumbers(line, LINE) &&
        holdsNumbers(asRecord(line)?.short, NEED) &&
        holdsNumbers(asRecord(line)?.long, NEED)
    )
  );
};

/** Another build of the estimator may answer otherwise. */
export function programStamp(program: string): string {
  try {
    const { size, mtimeMs } = statSync(program);
    return `${size}-${mtimeMs}`;
  } catch (error) {
    noteSuppressedError("memory-lines.program", error, "probe");
    return "";
  }
}

export class MemoryLines {
  private lines: Lines | undefined;

  constructor(
    private readonly file = path.join(
      getGlobalConfigDirFromEnv(),
      "local-engine",
      "memory-lines.json"
    )
  ) {}

  get(key: string): MemoryLine | undefined {
    return this.known()[key];
  }

  async put(key: string, line: MemoryLine): Promise<void> {
    const { [key]: _old, ...others } = this.known();
    const entries: Array<[string, MemoryLine]> = [...Object.entries(others), [key, line]];
    this.lines = Object.fromEntries(entries.slice(-MAX_LINES));
    try {
      await writeVersionedStore(this.file, SCHEMA_VERSION, this.lines, { validate: isLines });
    } catch (error) {
      noteSuppressedError("memory-lines.write", error, "best-effort");
    }
  }

  private known(): Lines {
    if (this.lines) return this.lines;
    const outcome = readVersionedStoreOutcomeSync<Lines>(this.file, {
      schemaVersion: SCHEMA_VERSION,
      validate: isLines
    });
    // The store keeps what it cannot read; these lines are only worth measuring again.
    if (outcome.state === "corrupt") rmSync(this.file, { force: true });
    this.lines = outcome.state === "ok" ? outcome.data : {};
    return this.lines;
  }
}
