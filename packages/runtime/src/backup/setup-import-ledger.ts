/**
 * Provenance of imported setup bundles: `<configDir>/setup-imports.json`,
 * one entry per bundle digest (a re-import updates its entry, never adds a
 * second one).
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { writeFileAtomic } from "../utils/atomic-write.js";
import { isRecord } from "../utils/unknown-record.js";
import { SETUP_IMPORT_LEDGER, type SetupItemKind } from "./setup-bundle-format.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

export interface SetupImportRecord {
  digest: string;
  name?: string;
  createdAt: string;
  importedAt: string;
  items: Array<{ id: string; kind: SetupItemKind; name: string }>;
}

export function readSetupImports(configDir: string): SetupImportRecord[] {
  const file = path.join(configDir, SETUP_IMPORT_LEDGER);
  if (!existsSync(file)) return [];
  try {
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
    const list = isRecord(raw) && Array.isArray(raw["imports"]) ? raw["imports"] : [];
    return list.filter(
      (entry): entry is SetupImportRecord =>
        isRecord(entry) && typeof entry["digest"] === "string" && Array.isArray(entry["items"])
    );
  } catch (error) {
    console.warn(`[setup] ignoring unreadable ${file}: ${unknownErrorMessage(error)}`);
    return [];
  }
}

/** Upsert by digest; items installed by an earlier import of the same bundle are kept. */
export function recordSetupImport(configDir: string, record: SetupImportRecord): void {
  const imports = readSetupImports(configDir);
  const previous = imports.find((entry) => entry.digest === record.digest);
  const items = [...(previous?.items ?? [])];
  for (const item of record.items) {
    if (!items.some((known) => known.id === item.id)) items.push(item);
  }
  const next = [...imports.filter((entry) => entry.digest !== record.digest), { ...record, items }];
  writeFileAtomic(
    path.join(configDir, SETUP_IMPORT_LEDGER),
    `${JSON.stringify({ version: 1, imports: next }, null, 2)}\n`
  );
}
