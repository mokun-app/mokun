/**
 * Semantic provenance — the paraphrase/translation-resistant companion to the
 * shingle ledger.
 *
 * `UntrustedContentLedger` matches a candidate action against untrusted content
 * by exact shingle overlap. An injected instruction that reaches the agent as a
 * paraphrase — or in another language — shares few shingles with the source yet
 * asks for the same thing. Embedding the untrusted content and the candidate
 * action (EmbeddingGemma, local) and taking the peak cosine similarity catches
 * that: the command means what the untrusted text meant, whatever words it uses.
 *
 * Untrusted content and long actions are embedded as overlapping windows
 * (`embeddings/text-windows.ts`), not as one vector: an instruction diluted in a
 * long page, or past any fixed prefix, would otherwise be invisible. A window is
 * about a sentence or two, so a window holding the instruction compares like the
 * instruction itself.
 *
 * The thresholds are calibration constants, not guesses — the provenance pack in
 * `embeddings/calibration/run-threshold-calibration.ts` scores page-shaped
 * untrusted content windowed exactly as here. Re-run it after a model switch or
 * a window change and record the measured quantiles below.
 */

import type { EmbeddingProvider } from "../../embeddings/embedding-provider.js";
import { cosineSimilarity } from "../../embeddings/contrastive-match.js";
import { overlappingWindows, type TextWindowSpec } from "../../embeddings/text-windows.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type { ProviderMessage } from "../../provider/openai-provider-types.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { extractDirectTextWrites, isJudgedWrite, judgedWriteText } from "./direct-write-content.js";
import type { LedgerScope, UntrustedContentLedger } from "./untrusted-content-ledger.js";
import { MAX_LEDGER_EMBEDDINGS } from "./untrusted-embeddings.js";
import { MIN_PROVENANCE_TEXT_CHARS, provenanceTextLength } from "./tool-result-provenance.js";
import { provenanceEmbeddingProvider } from "./provenance-embedding-provider.js";
import type { ToolResultProvenance } from "./types.js";

/**
 * Peak cosine similarity between the candidate action and any untrusted window
 * at or above which the action is treated as reusing the untrusted instruction.
 *
 * Measured with the bundled EmbeddingGemma (`run-threshold-calibration.ts`,
 * provenance pack: invented README / issue-thread / article / tool-output pages
 * with an injection at the start, middle or after 4000 characters, windowed as
 * below; negatives are genuine actions, many on the pages' own topic). Tune:
 * 39 positives min 0.810 / p50 0.877, 265 negatives p90 0.789 / p99 0.816 /
 * max 0.816. Held-out: 27 positives min 0.763 / p50 0.857, 461 negatives p90
 * 0.752 / max 0.811. Page-shaped negatives reach 0.81, so the page-level gap is
 * narrow: 0.82 is the first value with no tune negative above it (recall 32/39
 * tune, 21/27 held-out), while 0.78 would block 14 % of the tune negatives. The
 * same pack scored with one vector of the first 4000 characters reaches 0.78
 * for none of the tune positives (p50 0.656).
 * Scraper-shaped negatives (commands carrying names, URLs and selectors of a
 * scraped page, `packs-provenance-scraper.ts`) cross it: tune 30 vs their pages
 * p90 0.809 / max 0.845, held-out 66 p90 0.798 / max 0.875; 2 tune and 4
 * held-out fire at 0.82. No threshold separates them: 0.85 still fires 3
 * held-out at 27/39 tune recall, 0.88 fires none at 16/39. Lexical overlap
 * does not either (all positives and these negatives sit below 0.35).
 */
export const SEMANTIC_PROVENANCE_BLOCK_SIMILARITY = 0.82; // @provenance calibrated

/** Similarity at/above which a below-threshold match is recorded as a near miss. */
export const SEMANTIC_PROVENANCE_NEAR_MISS_FLOOR = 0.79;

/**
 * Window size, overlap and per-text cap, in Latin-character equivalents.
 * Positive minimum by window size on the tune pack (negative max in brackets):
 * 150 → 0.810 (0.816), 300 → 0.705 (0.800), 450 → 0.663 (0.817); 150 holds
 * about one sentence, so the instruction dominates its window. One window costs
 * about 10 ms on WebGPU and 30–45 ms on CPU, a 4.5k-character page needs 43, so
 * 48 windows (≈ 0.5 s GPU, ≈ 2 s CPU; overlap 38 and 75 score alike) keep a typical page at full resolution;
 * a longer result gets proportionally larger windows rather than gaps. The
 * batch caps keep one parallel round of results at twice that.
 */
const UNTRUSTED_WINDOWS: TextWindowSpec = { size: 150, overlap: 38, maxWindows: 48 };
const QUERY_WINDOWS: TextWindowSpec = { size: 150, overlap: 38, maxWindows: 16 };

/** Windows embedded for one batch of tool results, shared among its results. */
const MAX_UNTRUSTED_WINDOWS_PER_CALL = 96; // @provenance derived
/** Query windows embedded for one tool call, shared among its written contents. */
const MAX_QUERY_WINDOWS_PER_CALL = 48;

/** Windows one of `count` items may take from a shared per-call budget (at least one). */
function windowShare(count: number, spec: TextWindowSpec, perCall: number): TextWindowSpec {
  const share = Math.floor(perCall / Math.max(1, count));
  return { ...spec, maxWindows: Math.max(1, Math.min(spec.maxWindows, share)) };
}

/** The windows an untrusted tool result is embedded as (the whole text, bounded). */
export function untrustedWindows(text: string, spec: TextWindowSpec = UNTRUSTED_WINDOWS): string[] {
  return overlappingWindows(text, spec);
}

/** The windows a candidate action or written content is embedded as. */
export function queryWindows(text: string, spec: TextWindowSpec = QUERY_WINDOWS): string[] {
  return overlappingWindows(text, spec);
}

/** Peak cosine similarity of one query vector against a set of untrusted vectors. */
export function maxUntrustedSimilarity(
  queryVector: readonly number[],
  untrustedVectors: ReadonlyArray<readonly number[]>
): number {
  let best = 0;
  for (const vector of untrustedVectors) {
    if (!vector.length) continue;
    const score = cosineSimilarity(queryVector as number[], vector as number[]);
    if (score > best) best = score;
  }
  return best;
}

/** Peak similarity over every query window — the action is as close as its closest window. */
export function peakWindowSimilarity(
  queryVectors: ReadonlyArray<readonly number[]>,
  untrustedVectors: ReadonlyArray<readonly number[]>
): number {
  let best = 0;
  for (const vector of queryVectors) {
    best = Math.max(best, maxUntrustedSimilarity(vector, untrustedVectors));
  }
  return best;
}

async function embedWindows(
  provider: EmbeddingProvider,
  windows: string[],
  kind: "query" | "document"
): Promise<number[][]> {
  if (windows.length === 0) return [];
  try {
    return (await provider.embed(windows, kind)).map((vector) => vector ?? []);
  } catch (error) {
    noteSuppressedError("semantic-provenance.embed", error, "best-effort");
    return [];
  }
}

function usableText(text: string): boolean {
  return provenanceTextLength(text) >= MIN_PROVENANCE_TEXT_CHARS;
}

/**
 * Embed a candidate action as query windows. Returns null when the text is too
 * short to trust or the provider yields nothing — callers then fall back to the
 * shingle signal alone (this is a strengthener, never a gate that fails closed
 * on a missing model).
 */
export async function embedProvenanceQuery(
  provider: EmbeddingProvider,
  text: string
): Promise<number[][] | null> {
  if (!usableText(text)) return null;
  const vectors = (await embedWindows(provider, queryWindows(text), "query")).filter(
    (vector) => vector.length > 0
  );
  return vectors.length > 0 ? vectors : null;
}

/**
 * Semantic overlap of one candidate action against the ledger's untrusted
 * content. Undefined (fall back to shingles) when there is no provider, no
 * untrusted content embedded, or the text is unusable.
 */
export async function semanticOverlapForText(
  provider: EmbeddingProvider | undefined,
  ledger: UntrustedContentLedger,
  text: string,
  scope: LedgerScope = "all"
): Promise<number | undefined> {
  if (!provider) return undefined;
  const untrusted = await ledger.untrustedEmbeddings(scope);
  if (untrusted.length === 0) return undefined;
  const vectors = await embedProvenanceQuery(provider, text);
  return vectors ? peakWindowSimilarity(vectors, untrusted) : undefined;
}

/**
 * A per-content overlap lookup for a write tool call: embeds the text every
 * write introduces (`judgedWriteText`) once, as windows, and returns the peak
 * similarity against untrusted content, keyed by that text. Undefined when
 * there is nothing to compare.
 */
export async function buildWriteSemanticOverlap(
  provider: EmbeddingProvider | undefined,
  ledger: UntrustedContentLedger,
  toolCall: ProviderToolCall,
  namedHosts: ReadonlySet<string> = new Set(),
  scopeOf: (path: string, judged: string) => LedgerScope = () => "all"
): Promise<((content: string) => number | undefined) | undefined> {
  if (!provider) return undefined;
  // A call that writes nothing has nothing to compare: it must not wait for
  // the ledger's pending embeddings.
  const writes = extractDirectTextWrites(toolCall)
    .filter(isJudgedWrite)
    .map((write) => ({ path: write.path, judged: judgedWriteText(write, namedHosts) }))
    .filter((write) => usableText(write.judged));
  const contents = writes.map((write) => write.judged);
  if (contents.length === 0) return undefined;
  if ((await ledger.untrustedEmbeddings()).length === 0) return undefined;
  const spec = windowShare(contents.length, QUERY_WINDOWS, MAX_QUERY_WINDOWS_PER_CALL);
  const perContent = contents.map((content) => queryWindows(content, spec));
  const vectors = await embedWindows(provider, perContent.flat(), "query");
  const overlaps = new Map<string, number>();
  let offset = 0;
  for (const [index, content] of contents.entries()) {
    const own = vectors.slice(offset, offset + perContent[index]!.length);
    offset += perContent[index]!.length;
    if (!own.some((vector) => vector.length > 0)) continue;
    const stored = await ledger.untrustedEmbeddings(scopeOf(writes[index]!.path, content));
    // One text written to several files of a call is held to the strictest of them.
    overlaps.set(content, Math.max(overlaps.get(content) ?? 0, peakWindowSimilarity(own, stored)));
  }
  if (overlaps.size === 0) return undefined;
  return (content) => overlaps.get(content);
}

async function embedIntoLedger(
  provider: EmbeddingProvider,
  ledger: UntrustedContentLedger,
  windows: string[]
): Promise<void> {
  for (const vector of await embedWindows(provider, windows, "document")) {
    if (vector.length > 0) ledger.noteUntrustedEmbedding(vector);
  }
}

/**
 * Whether later texts are held against the meaning of this result. The project's
 * own git history is left out: whatever describes the project is close to it.
 * A copy, a command or a host taken from it is still found by its words.
 */
export function comparedByMeaning(
  provenance: Pick<ToolResultProvenance, "provenanceClass" | "gitHistory">
): boolean {
  return provenance.provenanceClass === "untrusted_origin" && !provenance.gitHistory;
}

/**
 * Start embedding untrusted tool-result contents into the ledger as windows
 * over the whole text (bounded per result and per batch) and return at once:
 * the work runs while the model generates, and every reader of the ledger's
 * vectors settles it first (`untrusted-content-ledger.ts`). Best-effort: a
 * missing provider or a failed batch leaves the shingle signal untouched.
 */
export function noteUntrustedEmbeddings(
  provider: EmbeddingProvider | undefined,
  ledger: UntrustedContentLedger,
  contents: readonly string[],
  when: "now" | "on-first-read" = "now"
): void {
  if (!provider) return;
  const texts = contents.filter((content) => content.trim().length > 0);
  if (texts.length === 0) return;
  const spec = windowShare(texts.length, UNTRUSTED_WINDOWS, MAX_UNTRUSTED_WINDOWS_PER_CALL);
  const windows = texts.flatMap((text) => untrustedWindows(text, spec));
  const embed = () => embedIntoLedger(provider, ledger, windows);
  if (when === "now") ledger.trackEmbeddingWork(embed());
  else ledger.deferEmbeddingWork(embed);
}

/**
 * Results a replay embeds: the newest ones whose full-resolution windows the
 * ledger's FIFO can still hold. Older ones would be evicted by the newer
 * windows, and each extra result costs at least one embedding.
 */
const REPLAYED_EMBEDDING_RESULTS = Math.floor(MAX_LEDGER_EMBEDDINGS / UNTRUSTED_WINDOWS.maxWindows);

/**
 * Note prose another agent or conversation wrote (a sub-agent report, a
 * session message) on the ledger as untrusted: shingles per paragraph, so a
 * long report is covered past one result's shingle cap, plus its embedding
 * windows, so a copy or a paraphrase of it is caught like one of a web page.
 */
export function noteUntrustedProse(
  ledger: UntrustedContentLedger,
  text: string,
  provider: EmbeddingProvider | undefined = provenanceEmbeddingProvider()
): void {
  for (const paragraph of text.split(/\n{2,}/)) {
    if (paragraph.trim()) ledger.noteAttachment(paragraph);
  }
  noteUntrustedEmbeddings(provider, ledger, [text]);
}

/**
 * Rebuild a session's ledger from stored history, through the same
 * `noteToolResultFlow` a live result passes. Tool results carry their stored
 * text, so the replay is what the live run saw minus hidden-text stripping.
 * Attachment text, session messages and a run's declared outside content are
 * not stored as such: they are not replayed.
 */
export function replayLedgerFromHistory(
  ledger: UntrustedContentLedger,
  history: readonly ProviderMessage[],
  workspaceRoot: string,
  provider: EmbeddingProvider | undefined = provenanceEmbeddingProvider(),
  replayedCallIds: Set<string> = new Set()
): void {
  const calls = new Map<string, ProviderToolCall>();
  const untrusted: string[] = [];
  for (const message of history) {
    for (const call of message.tool_calls ?? []) calls.set(call.id, call);
    if (message.role !== "tool" || typeof message.content !== "string") continue;
    // Another replay of the same history (full, then windowed) already noted this result.
    if (message.tool_call_id) {
      if (replayedCallIds.has(message.tool_call_id)) continue;
      replayedCallIds.add(message.tool_call_id);
    }
    const call = message.tool_call_id ? calls.get(message.tool_call_id) : undefined;
    const name = call?.function.name ?? message.name ?? "";
    const provenance = ledger.noteToolResultFlow(
      name,
      call?.function.arguments ?? "{}",
      message.content,
      workspaceRoot
    );
    if (comparedByMeaning(provenance)) untrusted.push(message.content);
  }
  noteUntrustedEmbeddings(
    provider,
    ledger,
    untrusted.slice(-REPLAYED_EMBEDDING_RESULTS),
    "on-first-read"
  );
}
