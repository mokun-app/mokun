/**
 * Answers of the Hugging Face hub kept on disk, so what was asked about once
 * stays known offline. Two processes may write a file; the later one wins, and
 * a lost entry costs one more lookup.
 */
import path from "node:path";

import { readVersionedStoreOutcomeSync, writeVersionedStore } from "../utils/storage-kit.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { asRecord } from "../utils/unknown-record.js";
import type { HuggingFaceModelCard } from "./huggingface-model-identity.js";

const SCHEMA_VERSION = 1; // @provenance contract
/** Weights rarely change after release; a corrected answer should still arrive within days. */
const FRESH_MS = 7 * 24 * 60 * 60 * 1_000; // @provenance design
const MAX_ENTRIES = 500; // @provenance cap

export interface HubStore<Value> {
  get(key: string): { value: Value; fresh: boolean } | undefined;
  put(key: string, value: Value): Promise<void>;
}

let storeDir: string | undefined;
const resets: Array<() => void> = [];

/** Keep the answers in `dir`. Without it (tests, one-off tools) nothing is written. */
export function configureHuggingFaceModelStore(dir: string | undefined): void {
  storeDir = dir;
  for (const reset of resets) reset();
}

/** One kind of answer in a file of its own; each entry holds its value under `field`. */
export function hubStore<Value>(
  file: string,
  isValue: (value: unknown) => boolean,
  field = "value"
): HubStore<Value> {
  type Entries = Record<string, { fetchedAt: number } & Record<string, unknown>>;
  let entries: Entries | undefined;
  resets.push(() => (entries = undefined));

  const options = {
    validate: (stored: unknown): stored is Entries => {
      const rows = asRecord(stored);
      return (
        !!rows &&
        Object.values(rows).every((entry) => {
          const row = asRecord(entry);
          return typeof row?.fetchedAt === "number" && isValue(row[field]);
        })
      );
    }
  };
  const pathOf = () => storeDir && path.join(storeDir, `${file}.json`);

  function loaded(): Entries {
    if (entries) return entries;
    const from = pathOf();
    if (!from) return {};
    const outcome = readVersionedStoreOutcomeSync<Entries>(from, {
      schemaVersion: SCHEMA_VERSION,
      ...options
    });
    entries = outcome.state === "ok" ? { ...outcome.data } : {};
    return entries;
  }

  return {
    get(key) {
      const entry = loaded()[key];
      if (!entry) return undefined;
      return { value: entry[field] as Value, fresh: Date.now() - entry.fetchedAt < FRESH_MS };
    },
    async put(key, value) {
      const to = pathOf();
      if (!to) return;
      const newest = Object.entries({
        ...loaded(),
        [key]: { [field]: value, fetchedAt: Date.now() }
      })
        .sort(([, a], [, b]) => b.fetchedAt - a.fetchedAt)
        .slice(0, MAX_ENTRIES);
      entries = Object.fromEntries(newest);
      try {
        await writeVersionedStore(to, SCHEMA_VERSION, entries, options);
      } catch (error) {
        noteSuppressedError("huggingface-model-store.put", error, "best-effort");
      }
    }
  };
}

/** What the hub says about a model this build does not list. */
export const hubCards = hubStore<HuggingFaceModelCard>(
  "models-hub",
  (card) => typeof asRecord(card)?.id === "string",
  "card"
);
