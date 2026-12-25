/**
 * The optional sorting pass over imported memories: merge exact duplicates,
 * give each a category, flag plans whose date is over and lines a newer one
 * replaces, and propose a profile and an answer style. An isolated
 * `streamChatCompletion` like `memory/memory-consolidator.ts`; without a model,
 * or when a call fails or runs out of time, the candidates come back as they
 * are with `sorted: false` — the review list never waits on this.
 */
import { StreamAccumulator } from "../agent/dialect/stream-accumulator.js";
import {
  IMPORT_SORT_SYSTEM_PROMPT,
  parseImportSortLines,
  type ImportSortReply
} from "../memory/extraction-recipe.js";
import type { ProviderGateway } from "../models/provider-types.js";
import { failOpenBounds } from "../utils/deadline.js";
import { opClass, recordDuration, resolveDeadline } from "../utils/learned-deadline.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { MemoryCandidate, ProfileProposal, StyleProposal } from "./import-bundle.js";
import { cleanAndMask } from "./import-text.js";

/** Memories sent to the model per call. @provenance design */
const SORT_BATCH_SIZE = 40;
/** Calls per import; what lies beyond stays unsorted. @provenance cap */
const MAX_SORT_BATCHES = 12;
/** Reply budget of one call: a short line per memory plus the profile and style lines. @provenance derived */
const SORT_MAX_TOKENS = 1_200;
/**
 * Prior for how long one sorting call may take before it is abandoned, until the model has latency samples.
 * @provenance prior
 */
const SORT_DEADLINE_MS = 60_000;

export interface SortInput {
  memories: MemoryCandidate[];
  gateway?: Pick<ProviderGateway, "streamChatCompletion"> | undefined;
  modelId?: string | undefined;
  now?: Date;
}

export interface SortResult {
  memories: MemoryCandidate[];
  profile?: ProfileProposal;
  style?: StyleProposal;
  /** True only when every memory went through the model. */
  sorted: boolean;
}

function exactKey(text: string): string {
  return text.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

/** Of memories with the same text, the dated newest (else the first) stays. */
export function mergeExactDuplicates(memories: readonly MemoryCandidate[]): MemoryCandidate[] {
  const kept = new Map<string, MemoryCandidate>();
  for (const memory of memories) {
    const key = `${memory.projectId ?? ""}\u0000${exactKey(memory.text)}`;
    const existing = kept.get(key);
    if (!existing || (memory.date ?? "") > (existing.date ?? "")) kept.set(key, memory);
  }
  const survivors = new Set(kept.values());
  return memories.filter((memory) => survivors.has(memory));
}

function listing(batch: readonly MemoryCandidate[]): string {
  return batch
    .map(
      (memory, index) =>
        `${index + 1} | ${memory.date ?? ""} | ${memory.text.replace(/\s*\n\s*/g, " ")}`
    )
    .join("\n");
}

async function askModel(
  gateway: Pick<ProviderGateway, "streamChatCompletion">,
  modelId: string,
  batch: readonly MemoryCandidate[],
  now: Date
): Promise<string | undefined> {
  const key = opClass("generate", "import-sort", modelId);
  const deadline = resolveDeadline(key, failOpenBounds(SORT_DEADLINE_MS));
  const started = performance.now();
  const acc = new StreamAccumulator();
  try {
    const stream = gateway.streamChatCompletion({
      model: modelId,
      max_tokens: SORT_MAX_TOKENS,
      enable_thinking: false,
      temperature: 0,
      messages: [
        { role: "system", content: IMPORT_SORT_SYSTEM_PROMPT },
        {
          role: "user",
          content: `Today is ${now.toISOString().slice(0, 10)} (UTC).\n${listing(batch)}`
        }
      ]
    });
    for await (const chunk of stream) {
      acc.append(chunk);
      if (performance.now() - started > deadline.ms) {
        recordDuration(key, deadline.ms, "timeout");
        return undefined;
      }
    }
  } catch (error) {
    recordDuration(key, performance.now() - started, "error");
    noteSuppressedError("import-sort.askModel", error, "best-effort");
    return undefined;
  }
  recordDuration(key, performance.now() - started, "ok");
  return acc.content;
}

function applyRows(batch: readonly MemoryCandidate[], reply: ImportSortReply): MemoryCandidate[] {
  return batch.map((memory, index) => {
    const row = reply.rows.get(index + 1);
    if (!row) return memory;
    const newer = row.supersededBy === undefined ? undefined : batch[row.supersededBy - 1];
    const supersededBy = newer && newer.id !== memory.id ? newer.id : undefined;
    return {
      ...memory,
      ...(row.category ? { category: row.category } : {}),
      flags: {
        ...memory.flags,
        past: row.past,
        ...(supersededBy ? { supersededBy } : {})
      },
      defaultKeep: memory.defaultKeep && !row.past && !supersededBy
    };
  });
}

function cleanedProfile(profile: ImportSortReply["profile"]): ProfileProposal | undefined {
  const out: ProfileProposal = {};
  for (const [key, value] of Object.entries(profile) as Array<[keyof ProfileProposal, string]>) {
    out[key] = cleanAndMask(value).text;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export async function sortImport(input: SortInput): Promise<SortResult> {
  const memories = mergeExactDuplicates(input.memories);
  const { gateway, modelId } = input;
  if (!gateway || !modelId || memories.length === 0) return { memories, sorted: false };
  const now = input.now ?? new Date();
  const sortedMemories: MemoryCandidate[] = [];
  const profile: ImportSortReply["profile"] = {};
  const style: ImportSortReply["style"] = {};
  let allSorted = true;
  for (let start = 0; start < memories.length; start += SORT_BATCH_SIZE) {
    const batch = memories.slice(start, start + SORT_BATCH_SIZE);
    const raw =
      start / SORT_BATCH_SIZE < MAX_SORT_BATCHES
        ? await askModel(gateway, modelId, batch, now)
        : undefined;
    if (raw === undefined) {
      allSorted = false;
      sortedMemories.push(...batch);
      continue;
    }
    const reply = parseImportSortLines(raw);
    sortedMemories.push(...applyRows(batch, reply));
    Object.assign(profile, reply.profile);
    Object.assign(style, reply.style);
  }
  const proposedProfile = cleanedProfile(profile);
  return {
    memories: sortedMemories,
    ...(proposedProfile ? { profile: proposedProfile } : {}),
    ...(Object.keys(style).length > 0 ? { style } : {}),
    sorted: allSorted
  };
}
