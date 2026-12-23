/**
 * Hub cards kept on disk, so a model this build does not list is asked about
 * once and stays known offline. Two processes may write the file; the later
 * one wins, and a lost card costs one more lookup.
 */
import path from "node:path";

import { readVersionedStoreOutcomeSync, writeVersionedStore } from "../utils/storage-kit.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { asRecord } from "../utils/unknown-record.js";
import type { HuggingFaceModelCard } from "./huggingface-model-identity.js";

interface StoredCard {
  card: HuggingFaceModelCard;
  fetchedAt: number;
}
type StoredCards = Record<string, StoredCard>;

const SCHEMA_VERSION = 1; // @provenance contract
/** Weights rarely change after release; a corrected card should still arrive within days. */
const FRESH_MS = 7 * 24 * 60 * 60 * 1_000; // @provenance design
const MAX_CARDS = 500; // @provenance cap

let storePath: string | undefined;
let cards: StoredCards | undefined;

/** Keep cards in `dir`. Without it (tests, one-off tools) nothing is written. */
export function configureHuggingFaceModelStore(dir: string | undefined): void {
  storePath = dir ? path.join(dir, "models-hub.json") : undefined;
  cards = undefined;
}

function isStoredCards(value: unknown): value is StoredCards {
  const rows = asRecord(value);
  return (
    !!rows &&
    Object.values(rows).every((entry) => {
      const row = asRecord(entry);
      return typeof row?.fetchedAt === "number" && typeof asRecord(row.card)?.id === "string";
    })
  );
}

const STORE_OPTIONS = { validate: isStoredCards };

function loaded(): StoredCards {
  if (cards) return cards;
  if (!storePath) return {};
  const outcome = readVersionedStoreOutcomeSync<StoredCards>(storePath, {
    schemaVersion: SCHEMA_VERSION,
    ...STORE_OPTIONS
  });
  cards = outcome.state === "ok" ? { ...outcome.data } : {};
  return cards;
}

export function storedHubCard(
  key: string
): { card: HuggingFaceModelCard; fresh: boolean } | undefined {
  const entry = loaded()[key];
  return entry && { card: entry.card, fresh: Date.now() - entry.fetchedAt < FRESH_MS };
}

export async function storeHubCard(key: string, card: HuggingFaceModelCard): Promise<void> {
  if (!storePath) return;
  const newest = Object.entries({ ...loaded(), [key]: { card, fetchedAt: Date.now() } })
    .sort(([, a], [, b]) => b.fetchedAt - a.fetchedAt)
    .slice(0, MAX_CARDS);
  cards = Object.fromEntries(newest);
  try {
    await writeVersionedStore(storePath, SCHEMA_VERSION, cards, STORE_OPTIONS);
  } catch (error) {
    noteSuppressedError("huggingface-model-store.storeHubCard", error, "best-effort");
  }
}
