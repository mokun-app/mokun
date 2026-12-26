/**
 * Write-time quality pipeline of the memory service: duplicate and
 * contradiction detection, recency-wins supersession of a same-topic memory,
 * semantic write-time dedup and the report of a same-theme neighbour.
 */

import type {
  ContradictionAlert,
  CreateMemoryInput,
  MemoryObservability,
  MemoryRecord,
  MemorySource
} from "./types.js";
import type { MemoryStore } from "./memory-store.js";
import type { MemoryQuery } from "./memory-query.js";
import type { MemoryEmbeddingService } from "./memory-embedding-service.js";
import { logMemory, textRef } from "./memory-log.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { lexicalOverlap } from "../utils/text-segmentation.js";

/** What the write pipeline reads and counts on; owned by `MemoryService`. */
export interface MemoryWriteDeps {
  store: MemoryStore;
  query: MemoryQuery;
  embeddings: MemoryEmbeddingService;
  obs: MemoryObservability;
}

export interface CreateMemoryResult {
  record: MemoryRecord;
  duplicates: MemoryRecord[] | undefined;
  contradiction: ContradictionAlert | undefined;
  superseded: string[] | undefined;
}

export interface CreateMemoryDedupResult extends CreateMemoryResult {
  /** True when the save confirmed an existing memory instead of inserting. */
  confirmedExisting: boolean;
  /** Same-theme memories that stay stored beside the new one. */
  related?: MemoryRecord[] | undefined;
}

/** A person wrote it: no model-sourced write may retire it. */
export function isHumanAuthored(source: MemorySource | undefined): boolean {
  return source === "user" || source === "manual";
}

/**
 * A memory built from outside content never acts on one that is not: it can
 * neither retire it nor strengthen it. What a page said stands beside what the
 * project's own chats established.
 */
function mayActOn(
  input: Pick<CreateMemoryInput, "fromOutsideContent">,
  existing: Pick<MemoryRecord, "fromOutsideContent">
): boolean {
  return input.fromOutsideContent !== true || existing.fromOutsideContent === true;
}

/**
 * Ceiling of a model-supplied confidence: the user level (1.0) is not the model's to claim.
 * @provenance cap
 */
const MODEL_CONFIDENCE_CEILING = 0.95;

function incomingConfidence(input: CreateMemoryInput): number {
  const stated = input.confidence ?? (input.source === "user" ? 1.0 : 0.7);
  return isHumanAuthored(input.source) ? stated : Math.min(stated, MODEL_CONFIDENCE_CEILING);
}

/** Pick the most authoritative conflicting record (confidence, then recency). */
function strongest(records: MemoryRecord[]): MemoryRecord {
  return [...records].sort((a, b) =>
    b.confidence !== a.confidence ? b.confidence - a.confidence : b.createdAt - a.createdAt
  )[0]!;
}

/**
 * Create a new memory record with quality checks.
 *
 * Before inserting, checks for potential duplicates and contradictions.
 * Returns the created record along with any warnings.
 */
export function createMemory(
  deps: MemoryWriteDeps,
  rawInput: CreateMemoryInput,
  options: { retire?: boolean } = {}
): CreateMemoryResult {
  const { store, query, embeddings, obs } = deps;
  const input = { ...rawInput, confidence: incomingConfidence(rawInput) };

  // Check for duplicates first
  const duplicates = query.findDuplicates(input.workspaceHash, input.topic, input.supersedes);

  // Filter out the current record being updated (if supersedes is set)
  const relevantDuplicates = duplicates.filter(
    (d) => d.id !== input.supersedes && d.confidence > 0.01
  );

  let contradiction: ContradictionAlert | undefined;

  // Check for contradictions if we found similar topics
  if (relevantDuplicates.length > 0) {
    contradiction = detectContradictions(input, relevantDuplicates);
  }

  // Recency-wins supersession (write-time conflict resolution): when the new
  // memory contradicts existing same-topic records AND is at least as
  // confident, retire the old ones so retrieval never surfaces stacked,
  // contradictory facts. Lower-confidence writes (e.g. auto-extraction at
  // 0.6) can never clobber a more trusted memory — they're kept side by side
  // for the read-time ranker / later consolidation. A model-sourced write never
  // retires a memory a person wrote, whatever confidence it states.
  const newConfidence = incomingConfidence(input);
  const supersedeTargets = (
    options.retire === false ? [] : (contradiction?.conflictingRecords ?? [])
  ).filter(
    (c) =>
      newConfidence >= c.confidence &&
      (isHumanAuthored(input.source) || !isHumanAuthored(c.source)) &&
      mayActOn(input, c)
  );

  const createInput =
    supersedeTargets.length > 0 && input.supersedes === undefined
      ? { ...input, supersedes: strongest(supersedeTargets).id }
      : input;

  const record = store.create(createInput);

  for (const target of supersedeTargets) {
    store.markSuperseded(target.id, record.id, "superseded by newer memory (recency-wins)");
  }
  // The writer reads the outcome: a conflict the save resolved is not one left to keep or review.
  if (contradiction && supersedeTargets.length === contradiction.conflictingRecords.length) {
    contradiction = { ...contradiction, suggestedAction: "overwrite" };
  }

  // Fire-and-forget semantic vector — never blocks or fails the save.
  embeddings.scheduleEmbed([record]);

  obs.writes++;
  if (relevantDuplicates.length > 0) obs.duplicatesFlagged++;
  if (contradiction) obs.contradictionsFlagged++;
  obs.superseded += supersedeTargets.length;
  logMemory("write", {
    topic: textRef(record.topic),
    category: record.category,
    confidence: record.confidence,
    source: record.source,
    duplicates: relevantDuplicates,
    superseded: supersedeTargets.map((t) => t.id)
  });

  return {
    record,
    duplicates: relevantDuplicates.length > 0 ? relevantDuplicates : undefined,
    contradiction,
    superseded: supersedeTargets.length > 0 ? supersedeTargets.map((t) => t.id) : undefined
  };
}

/**
 * A paraphrase of an existing same-category live memory (doc→doc cosine ≥ the
 * calibrated near-duplicate bar) is a re-confirmation, not a new record:
 * refresh lastValidatedAt and give a small capped confidence bump. Returns
 * null when there is no such memory.
 */
async function confirmNearDuplicate(
  deps: MemoryWriteDeps,
  input: CreateMemoryInput
): Promise<CreateMemoryDedupResult | null> {
  const { store, embeddings, obs } = deps;
  const near = await embeddings.findNearDuplicate(input.topic, input.content, [
    input.workspaceHash
  ]);
  if (!near) return null;
  const existing = store.getById(near.memoryId);
  if (!existing || existing.category !== input.category || existing.state !== "live") return null;
  const incoming = incomingConfidence(input);
  // Bump is capped at 0.95 so agent confirmations never fabricate
  // user-grade certainty; an already-higher confidence is never lowered.
  const bumped = Math.max(
    existing.confidence,
    Math.min(0.95, Math.max(existing.confidence, incoming) + 0.05)
  );
  const updated = mayActOn(input, existing)
    ? (store.update({ id: existing.id, confidence: bumped }) ?? existing)
    : existing;
  obs.duplicatesFlagged++;
  logMemory("confirmed-existing", {
    topic: textRef(existing.topic),
    similarity: Math.round(near.similarity * 100) / 100,
    confidence: updated.confidence
  });
  return {
    record: updated,
    duplicates: undefined,
    contradiction: undefined,
    superseded: undefined,
    confirmedExisting: true
  };
}

/**
 * The live memory of the same category that is about the same theme as
 * `input` (cosine in the related band), or null. Similarity cannot tell a
 * changed version of a fact from a different fact about the same area, so the
 * neighbour is reported with the save and stays stored: a wrong guess here
 * would silently delete a fact. A writer who means to replace a memory says so
 * by saving under its topic ({@link createMemory}).
 */
async function relatedMemory(
  deps: MemoryWriteDeps,
  input: CreateMemoryInput
): Promise<MemoryRecord | null> {
  const { store, embeddings } = deps;
  const related = await embeddings.findRelated(input.topic, input.content, [input.workspaceHash]);
  if (!related) return null;
  const existing = store.getById(related.memoryId);
  if (!existing || existing.category !== input.category || existing.state !== "live") return null;
  logMemory("related", {
    topic: textRef(input.topic),
    related: textRef(existing.topic),
    similarity: Math.round(related.similarity * 100) / 100
  });
  return existing;
}

/**
 * Create with SEMANTIC write-time dedup: a paraphrase of an existing memory is
 * a re-confirmation instead of a copy (the topic-LIKE duplicate check misses
 * paraphrases like "dark-mode-preference" vs "user prefers dark mode").
 * Falls back to the plain `createMemory` when embeddings are unavailable.
 */
export function createMemoryWithSemanticDedup(
  deps: MemoryWriteDeps,
  input: CreateMemoryInput
): Promise<CreateMemoryDedupResult> {
  return serializedPerWorkspace(deps.store, input.workspaceHash, () =>
    createWithSemanticDedup(deps, input)
  );
}

/** Tail of the save chain per store and workspace. */
const saveChains = new WeakMap<MemoryStore, Map<string, Promise<unknown>>>();

/**
 * The near-duplicate lookup awaits the embedder before the insert, so two
 * saves of one fact would both find nothing and both insert. Saves of a
 * workspace therefore run one after the other, each seeing the last one's
 * record and vector.
 */
function serializedPerWorkspace<T>(
  store: MemoryStore,
  workspaceHash: string,
  run: () => Promise<T>
): Promise<T> {
  let chains = saveChains.get(store);
  if (!chains) {
    chains = new Map<string, Promise<unknown>>();
    saveChains.set(store, chains);
  }
  const result = (chains.get(workspaceHash) ?? Promise.resolve()).then(run);
  const tail = result.then(
    () => undefined,
    (error: unknown) => noteSuppressedError("memory-write-pipeline.saveChain", error, "probe")
  );
  chains.set(workspaceHash, tail);
  void tail.then(() => {
    if (chains.get(workspaceHash) === tail) chains.delete(workspaceHash);
  });
  return result;
}

async function createWithSemanticDedup(
  deps: MemoryWriteDeps,
  input: CreateMemoryInput
): Promise<CreateMemoryDedupResult> {
  const confirmed = await confirmNearDuplicate(deps, input);
  if (confirmed) return confirmed;

  // Looked up before the insert, so the new record is not its own neighbour.
  const related = await relatedMemory(deps, input);
  const created = createMemory(deps, input);
  // Persist the vector NOW (synchronously, via embedAndStore) so a paraphrase
  // later in the same batch — or seconds later — already dedups against it.
  // embedAndStore persists its own vectors; the fire-and-forget scheduleEmbed
  // inside createMemory() is a no-op race here, so suppress the double embed by
  // waiting on this call instead of scheduling a second one.
  try {
    await embedAndStoreExactlyOnce(deps, created.record);
  } catch (error) {
    // Best-effort; backfill will catch it.
    noteSuppressedError("memory-write-pipeline.createWithSemanticDedup", error);
  }
  const kept = related && !created.superseded?.includes(related.id) ? [related] : undefined;
  return { ...created, related: kept, confirmedExisting: false };
}

/**
 * Persist the vector for a freshly created record exactly once. The record
 * was already scheduled by createMemory()'s fire-and-forget path; this awaited
 * call must not embed the same text a second time, so it embeds only when
 * the scheduled pass has not already stored a vector for the record.
 */
async function embedAndStoreExactlyOnce(
  deps: MemoryWriteDeps,
  record: MemoryRecord
): Promise<void> {
  const existingVector = (
    await deps.store.loadEmbeddingsForWorkspaces(deps.embeddings.model, [record.workspaceHash])
  ).some((entry) => entry.memoryId === record.id);
  if (existingVector) return;
  await deps.embeddings.embedAndStore([record]);
}

/**
 * Detect contradictions between a new record and existing records.
 *
 * A contradiction is flagged when:
 * - Same topic and category
 * - Content appears to conflict (simple heuristic: low lexical overlap)
 * - Different sources with different confidence levels
 */
export function detectContradictions(
  newInput: CreateMemoryInput,
  existingRecords: MemoryRecord[]
): ContradictionAlert | undefined {
  // Flag contradictions for reasonably-confident writes. The gate sits below
  // the agent-tool default (0.7) and auto-extraction (0.6) so genuine updates
  // are caught, while the same-topic + low-overlap requirement below keeps
  // false positives rare. Actual retirement is still gated on recency-wins
  // (new confidence ≥ old) by the caller.
  const newConfidence = incomingConfidence(newInput);

  if (newConfidence < 0.55) {
    return undefined; // Don't flag very low-confidence entries
  }

  const conflicts: MemoryRecord[] = [];

  for (const existing of existingRecords) {
    // Same topic and category is a strong signal
    if (existing.topic === newInput.topic && existing.category === newInput.category) {
      // Check content overlap — simple heuristic
      const overlap = lexicalOverlap(existing.content, newInput.content);

      // Low overlap with same topic suggests contradiction
      if (overlap < 0.3 && existing.confidence > 0.5) {
        conflicts.push(existing);
      }
    }
  }

  if (conflicts.length === 0) {
    return undefined;
  }

  // Determine suggested action based on source priority
  let suggestedAction: "review" | "overwrite" | "keep-both" = "review";

  if (newInput.source === "user") {
    suggestedAction = "overwrite"; // User input takes precedence
  } else if (conflicts.every((c) => c.source === "agent-tool")) {
    suggestedAction = "keep-both"; // Both are agent-inferred, keep both for review
  }

  return {
    newRecord: {
      id: "", // Not yet created
      workspaceHash: newInput.workspaceHash,
      sessionId: newInput.sessionId,
      category: newInput.category,
      topic: newInput.topic,
      content: newInput.content,
      confidence: newConfidence,
      source: newInput.source ?? "agent-tool",
      lastValidatedAt: Date.now(),
      createdAt: Date.now(),
      supersedes: undefined,
      tags: newInput.tags ?? [],
      sessionIdRef: newInput.sessionId,
      state: "live",
      deletedAt: undefined
    },
    conflictingRecords: conflicts,
    suggestedAction
  };
}
