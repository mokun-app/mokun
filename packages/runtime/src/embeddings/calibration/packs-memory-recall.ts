/**
 * Memory-recall pack for `memory-recall-rows.ts`.
 *
 * The gate asks: does `recall_memories` put the memory that answers a question
 * among its first results? Four invented workspaces (English, English, German,
 * Japanese) of 24 memories each, 16 questions each, one answering memory per
 * question. The questions come in three kinds that pull the blend of relevance,
 * confidence and recency in different directions: `pair` (an old, low-confidence
 * memory and a newer, confident one state the same thing; the newer answers),
 * `stale` (the answering memory is old and less confident, while fresher memories
 * share a few words with the question) and `plain` (an ordinary lookup, an answer of
 * any age). Eleven questions per workspace are tune, five are held-out; the
 * held-out answers are never an answer to a tune question. Everything is invented.
 */

import { HOSHIYOMI } from "./packs-memory-recall-hoshiyomi.js";
import { KIOSK } from "./packs-memory-recall-kiosk.js";
import { ORBIT } from "./packs-memory-recall-orbit.js";
import { TIDEWATER } from "./packs-memory-recall-tidewater.js";
import type { PackWorkspace } from "./packs-memory-recall-types.js";

export type {
  PackMemory,
  PackQuery,
  PackWorkspace,
  RecallKind
} from "./packs-memory-recall-types.js";

export const MEMORY_RECALL_WORKSPACES: PackWorkspace[] = [ORBIT, TIDEWATER, KIOSK, HOSHIYOMI];
