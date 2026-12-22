/**
 * LLM-driven memory consolidation — the "sleep" pass of the memory system.
 *
 * Write-time semantic dedup stops exact paraphrases, and the lexical
 * compactor collapses near-identical rows, but months of auto-extraction
 * still accumulate many small RELATED facts ("uses React", "prefers React
 * with Vite", "the frontend is React 19") where one dense memory would
 * retrieve better. This pass finds such clusters via embedding similarity
 * and asks the extraction model to rewrite a cluster into fewer, denser
 * memories; the originals are retired as supersede-tombstones.
 *
 * Discipline:
 *  - Idle-time only, one cluster per pass, throttled between passes.
 *  - Reentrancy-guarded and deadline-bounded — a slow remote model can never
 *    wedge the slot or pile up requests.
 *  - Conservative by construction: user-sourced memories and session
 *    episodes are never rewritten, an empty/oversized model reply changes
 *    nothing, and the rewrite must actually shrink the cluster.
 *  - Time-aware: the rewrite prompt sees recorded days; new rows inherit the
 *    newest cluster `createdAt` so they do not look "recorded today".
 *
 * Isolated `streamChatCompletion` (own system prompt) — not mid-loop
 * `buildWarmSideCall`. See `docs/Harness-Intentional-Exceptions.md`.
 */

import { StreamAccumulator } from "../agent/stream-accumulator.js";
import { unitDot, unitVector } from "../embeddings/contrastive-match.js";
import type { ProviderGateway } from "../provider/provider-types.js";
import { failOpenBounds } from "../utils/deadline.js";
import { opClass, recordDuration, resolveDeadline } from "../utils/learned-deadline.js";
import { CooperativeSlice } from "../utils/cooperative-slice.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { timeSessionOpAsync } from "../utils/session-timing.js";
import { parseExtraction } from "./extraction-recipe.js";
import { MEMORY_RELATED_SIMILARITY } from "./memory-embedding-service.js";
import { isHumanAuthored } from "./memory-write-pipeline.js";
import { newestMemoryRecordedAt } from "./memory-record-format.js";
import { type MemoryService } from "./memory-service.js";
import type { MemoryCategory, MemoryRecord } from "./types.js";

/**
 * Doc→doc cosine band for "same theme, worth consolidating" — shared with the
 * write-time neighbour report ({@link MEMORY_RELATED_SIMILARITY} in
 * memory-embedding-service.ts): with EmbeddingGemma 2 different memories
 * measured 0.604–0.689 and same-subject facts 0.784–0.893, so the band floor
 * (0.73) sits above unrelated while still catching related facts (and any
 * near-dups that slipped past write-time dedup).
 */
const RELATED_SIMILARITY = MEMORY_RELATED_SIMILARITY;
/** A cluster needs this many members to be worth an LLM call. */
const MIN_CLUSTER_SIZE = 3; // @provenance design
/** Cap the cluster so the rewrite prompt stays small and lossless. */
const MAX_CLUSTER_SIZE = 6; // @provenance cap
/**
 * Prior for how long one consolidation pass may take before it is abandoned, until the model has latency samples.
 * @provenance prior
 */
const CONSOLIDATION_DEADLINE_MS = 60_000;
/** Minimum quiet time between passes — this is a background enrichment. */
const DEFAULT_MIN_INTERVAL_MS = 30 * 60 * 1000; // @provenance design

const CONSOLIDATION_SYSTEM_PROMPT = `You consolidate an assistant's long-term memories. /no_think Do not reason at length.
Below are stored memories about the same theme, each tagged with the UTC day it was recorded. Rewrite them into FEWER, denser memories (1 or 2) that preserve EVERY concrete fact, name, path, number, decision, and caveat. Do not invent anything and do not generalize specifics away.
Today's date is given in the user message. Treat a newer recorded day as the current state when facts conflict — do not present an older contradicting fact as still true. If remaining facts come from different months, keep the recorded day in the rewritten sentences ("As of YYYY-MM-DD, …").
Reply with ONLY a JSON array of 1-2 items: [{"category":"preference|fact|decision|convention|context|project-structure","topic":"3-6 word title","content":"1-3 self-contained sentences"}]
If these are actually DISTINCT facts that must not be merged, reply with exactly [].`;

/** Only model-written, non-episode, live memories from the project's own chats may be rewritten: a merge would lose where a text came from. */
function isConsolidatable(record: MemoryRecord): boolean {
  return (
    record.state === "live" &&
    !isHumanAuthored(record.source) &&
    record.fromOutsideContent !== true &&
    record.confidence < 0.95 &&
    !record.tags.includes("episode")
  );
}

/**
 * Indices of the largest same-theme cluster among `units` (a null entry has
 * no vector and never joins one), or null when none reaches
 * {@link MIN_CLUSTER_SIZE}.
 *
 * A candidate joins the best cluster when it is similar to the seed and
 * not yet CLAIMED by an earlier (larger) cluster — membership is only
 * claimed after a cluster qualifies, so a sub-threshold seed never absorbs
 * members similar to it and starves the genuinely best cluster.
 *
 * Similarity is symmetric, so each pair is compared once: a seed compares
 * itself with the later, unclaimed candidates and reads its earlier
 * neighbors from `related`, which every earlier unclaimed seed filled in.
 * Claimed candidates never come back, so skipping them is exact.
 */
async function pickCluster(
  units: ReadonlyArray<Float32Array | null>,
  slice: CooperativeSlice
): Promise<number[] | null> {
  const count = units.length;
  const related = new Uint32Array(Math.ceil((count * count) / 32));
  const claimed = new Uint8Array(count);
  let best: number[] | null = null;
  for (let seed = 0; seed < count; seed++) {
    const seedUnit = units[seed];
    if (claimed[seed] || !seedUnit) continue;
    for (let later = seed + 1; later < count; later++) {
      const unit = units[later];
      if (claimed[later] || !unit) continue;
      if (unitDot(seedUnit, unit) >= RELATED_SIMILARITY) {
        const bit = seed * count + later;
        related[bit >>> 5]! |= 1 << (bit & 31);
        const mirror = later * count + seed;
        related[mirror >>> 5]! |= 1 << (mirror & 31);
      }
      if (slice.expired()) await slice.yield();
    }
    const cluster = [seed];
    for (let other = 0; other < count && cluster.length < MAX_CLUSTER_SIZE; other++) {
      if (other === seed || claimed[other]) continue;
      const bit = seed * count + other;
      if (related[bit >>> 5]! & (1 << (bit & 31))) cluster.push(other);
    }
    // Only a qualifying cluster claims its members; a sub-threshold group
    // stays available as seeds/members for later clusters.
    if (cluster.length >= MIN_CLUSTER_SIZE) {
      for (const member of cluster) claimed[member] = 1;
      if (!best || cluster.length > best.length) best = cluster;
    }
  }
  return best;
}

export class MemoryConsolidator {
  private readonly gateway: Pick<ProviderGateway, "streamChatCompletion">;
  private readonly memoryService: MemoryService;
  private readonly getModelId: () => string;
  private readonly minIntervalMs: number;
  private running = false;
  private lastRunAt = 0;

  constructor(options: {
    gateway: Pick<ProviderGateway, "streamChatCompletion">;
    memoryService: MemoryService;
    getModelId: () => string;
    /** Override the pass throttle (tests). */
    minIntervalMs?: number;
  }) {
    this.gateway = options.gateway;
    this.memoryService = options.memoryService;
    this.getModelId = options.getModelId;
    this.minIntervalMs = options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS;
  }

  /**
   * Run one consolidation pass for a workspace. Returns the number of
   * memories retired into a consolidated record (0 on skip/throttle/failure).
   */
  async run(workspaceHash: string): Promise<number> {
    if (this.running) return 0;
    if (Date.now() - this.lastRunAt < this.minIntervalMs) return 0;

    // The attempt is throttled, not only a pass that found something: a scan
    // that finds no cluster would otherwise repeat on every session switch.
    this.running = true;
    this.lastRunAt = Date.now();
    try {
      const cluster = await timeSessionOpAsync("memory.consolidate.scan", () =>
        this.findCluster(workspaceHash)
      );
      if (!cluster) return 0;
      const rewritten = await this.rewriteCluster(cluster);
      if (rewritten.length === 0 || rewritten.length >= cluster.length) return 0;

      // Insert the consolidated record(s) first, then retire the originals
      // into the first one — retrieval never sees a gap.
      const recordedAt = newestMemoryRecordedAt(cluster);
      const created: MemoryRecord[] = [];
      for (const item of rewritten) {
        const { record } = this.memoryService.create({
          workspaceHash,
          sessionId: "memory-consolidation",
          category: this.validCategory(item.category, cluster),
          topic: item.topic,
          // Consolidation rewrites; it must not fabricate certainty.
          confidence: Math.min(0.8, Math.max(...cluster.map((m) => m.confidence))),
          content: item.content,
          source: "agent-observation",
          tags: ["consolidated"],
          createdAt: recordedAt
        });
        created.push(record);
      }

      const store = this.memoryService.getStore();
      let retired = 0;
      for (const member of cluster) {
        if (store.markSuperseded(member.id, created[0]!.id, "consolidated into denser memory")) {
          retired++;
        }
      }
      console.error(
        `[memory] consolidated cluster=${cluster.length} into=${created.length} topics=${JSON.stringify(created.map((r) => r.topic))}`
      );
      return retired;
    } catch (error) {
      noteSuppressedError("memory-consolidator.run", error);
      return 0; // background enrichment — never a gate
    } finally {
      this.running = false;
    }
  }

  /** Largest same-theme cluster of consolidatable memories, if any (see {@link pickCluster}). */
  private async findCluster(workspaceHash: string): Promise<MemoryRecord[] | null> {
    const store = this.memoryService.getStore();
    const candidates = store.getAllForWorkspace(workspaceHash).filter(isConsolidatable);
    if (candidates.length < MIN_CLUSTER_SIZE) return null;

    const slice = new CooperativeSlice();
    await slice.yield(); // the record read above and the vector load below are separate blocks
    const vectors = new Map(
      (
        await store.loadEmbeddingsForWorkspaces(this.memoryService.embeddings.model, [
          workspaceHash
        ])
      ).map((entry) => [entry.memoryId, entry.vector])
    );
    const units: Array<Float32Array | null> = [];
    for (const candidate of candidates) {
      const vector = vectors.get(candidate.id);
      units.push(vector ? unitVector(vector) : null);
      if (slice.expired()) await slice.yield();
    }
    const members = await pickCluster(units, slice);
    return members && members.map((index) => candidates[index]!);
  }

  private async rewriteCluster(
    cluster: MemoryRecord[]
  ): Promise<Array<{ category: string; topic: string; content: string }>> {
    const today = new Date().toISOString().slice(0, 10);
    const listing = cluster
      .map(
        (m, i) =>
          `${i + 1}. [${m.category}] (${new Date(m.createdAt).toISOString().slice(0, 10)}) ${m.topic}: ${m.content}`
      )
      .join("\n");

    const acc = new StreamAccumulator();
    const modelId = this.getModelId();
    const key = opClass("generate", "memory-consolidation", modelId);
    const deadline = resolveDeadline(key, failOpenBounds(CONSOLIDATION_DEADLINE_MS));
    const started = performance.now();
    const stream = this.gateway.streamChatCompletion({
      model: modelId,
      max_tokens: 500,
      enable_thinking: false,
      temperature: 0,
      messages: [
        { role: "system", content: CONSOLIDATION_SYSTEM_PROMPT },
        { role: "user", content: `Today is ${today} (UTC).\n${listing}` }
      ]
    });
    try {
      for await (const chunk of stream) {
        acc.append(chunk);
        if (performance.now() - started > deadline.ms) {
          recordDuration(key, deadline.ms, "timeout");
          return []; // abandon — retried on a later pass
        }
      }
    } catch (error) {
      recordDuration(key, performance.now() - started, "error");
      throw error;
    }
    recordDuration(key, performance.now() - started, "ok");
    // Consolidation may output at most 2 memories.
    return parseExtraction(acc.content).slice(0, 2);
  }

  /** The model's category when valid; otherwise the cluster's dominant one. */
  private validCategory(category: string, cluster: MemoryRecord[]): MemoryCategory {
    const valid: MemoryCategory[] = [
      "project-structure",
      "decision",
      "convention",
      "fact",
      "context",
      "preference"
    ];
    if ((valid as string[]).includes(category)) return category as MemoryCategory;
    return cluster[0]!.category;
  }
}
