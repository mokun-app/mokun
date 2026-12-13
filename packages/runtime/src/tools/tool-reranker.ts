/**
 * Lexical tool reranker — scores tools against the user query to reduce the
 * number of tool schemas sent to the LLM per turn.
 *
 * Inspired by AnythingLLM's ToolReranker (Mintplex-Labs/anything-llm), but
 * implemented with zero ML dependencies using TF-IDF-style term matching.
 * This is appropriate for a terminal agent where latency matters and an
 * embedding model would add startup overhead.
 *
 * Strategy:
 *  - A tiny always-on set is never filtered.
 *  - Callers can add mode-specific always-on tools through extraAlwaysOn.
 *  - Dynamic tools (git, web, write variants) are scored against the query.
 *  - Top (topN - alwaysOnCount) dynamic tools are retained.
 *
 * Typical reduction: builtin + MCP tools -> 14-20 schemas, saving prompt tokens
 * per turn on a small MoE model like Qwen3.6-35B-A3B.
 */

import { foldForMatch, isSearchableWord, segmentWords } from "../utils/text-segmentation.js";

export interface RankableTool {
  name: string;
  description?: string;
  parameters?: Record<string, unknown>;
  execute?: (args: string) => Promise<string>;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Always-on set — these tools are never filtered regardless of query.
// ---------------------------------------------------------------------------

// Small-model tool selection degrades well before 40 schemas — this base set
// is a HARD CORE of ~10 tools a coding turn can always need. Everything else
// is demand-surfaced: surface pins re-add what a surface is known to need
// (prepare-tools: the code core pins shell + codegraph, verify/greenfield
// intent pins the heavy verifier / planning stacks via code-surface-policy,
// web-research intent pins web tools), the reranker scores the rest against the query, and
// the orchestrator's narrated-missing-tool refresh re-loads any tool the model
// names that was filtered out.
//
// Deliberately NOT in the base set (demand-surfaced):
// workspace_glob/append/edit (read/write variants the core pair covers),
// workspace_edit_anchored (recovery-only; edit-strategy plane prefers replace),
// web_fetch, project_map / workplan / workspace_bootstrap_stack (greenfield pin),
// extract_memory / recall_memories (memory injection is automatic),
// index/search_project_knowledge, search_docs, codegraph_* (query terms about
// code rank them in; the code core pins them), create_presentation and other
// artifact/office schemas (chat surface only — filtered in prepare-tools).
// Extra writers cost small-model selection accuracy every turn; the
// narrated-missing-tool refresh re-loads them on demand.
const ALWAYS_ON = new Set([
  // Core read / navigation.
  "workspace_read",
  "workspace_ls",
  "workspace_search",
  // Core write / edit — ONE whole-file tool and ONE targeted search/replace tool.
  "workspace_create",
  "workspace_replace",
  // Canonical frontdoors. Legacy implementations are intentionally not
  // pinned here; code-mode surface ownership hides them from parentTools.
  "workplan",
  "git",
  "shell_task",
  "workspace_navigate",
  // Human-in-the-loop decisions. Cheap schema, critical when a run genuinely blocks.
  "request_user_input",
  "request_run_goal",
  // Delegation — only retained when the tool actually exists.
  "spawn_subagent",
  "subagent_task",
  // Web search — cheap schema, promised by the system prompt in every mode.
  "web_search"
]);

/** Folded ICU words of any script — no stopword list (rarity weighs them). */
function extractTerms(text: string): string[] {
  return [...new Set(segmentWords(foldForMatch(text)).filter(isSearchableWord))];
}

// ---------------------------------------------------------------------------
// Tool text representation
// ---------------------------------------------------------------------------

function toolToText(tool: RankableTool): string {
  const parts: string[] = [tool.name.replace(/_/g, " ")];
  if (tool.description) parts.push(tool.description);

  const props = tool.parameters?.properties;
  if (props && typeof props === "object") {
    for (const [key, val] of Object.entries(props as Record<string, unknown>)) {
      parts.push(key.replace(/_/g, " "));
      if (val && typeof val === "object") {
        const desc = (val as Record<string, unknown>).description;
        if (typeof desc === "string") parts.push(desc);
      }
    }
  }

  return foldForMatch(parts.join(" "));
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

// Builtins are static, but MCP tools can hot-reload under the same name with a
// different description/schema. Key the cache by the full ranking surface so a
// hot reload cannot keep scoring stale metadata.
const _toolTextCache = new Map<string, string>();
const MAX_TOOL_TEXT_CACHE_ENTRIES = 1_000; // @provenance cap

function toolTextCacheKey(tool: RankableTool): string {
  return JSON.stringify([tool.name, tool.description ?? "", tool.parameters ?? null]);
}

function getCachedToolText(tool: RankableTool): string {
  const key = toolTextCacheKey(tool);
  const cached = _toolTextCache.get(key);
  if (cached !== undefined) return cached;
  const text = toolToText(tool);
  if (_toolTextCache.size >= MAX_TOOL_TEXT_CACHE_ENTRIES) {
    const oldest = _toolTextCache.keys().next().value;
    if (oldest !== undefined) _toolTextCache.delete(oldest);
  }
  _toolTextCache.set(key, text);
  return text;
}

function scoreTool(
  tool: RankableTool,
  queryTerms: string[],
  termWeight: ReadonlyMap<string, number>
): number {
  if (queryTerms.length === 0) return 0;

  const text = getCachedToolText(tool);
  let score = 0;

  // Description + param term overlap, weighted by rarity across the ranked
  // tools: a word nearly every tool contains (articles, prepositions) weighs
  // ~0 in any language, so no stopword list is needed.
  for (const term of queryTerms) {
    if (text.includes(term)) score += termWeight.get(term) ?? 0;
  }

  // Bonus: a query term exactly matches a name segment (e.g. "git" → git_commit).
  const nameParts = tool.name.split("_");
  for (const part of nameParts) {
    if (part.length >= 3 && queryTerms.includes(part)) score += 2;
  }

  return score;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface RerankOptions {
  /** Maximum tools to return (default 30). */
  topN?: number;
  /** Extra tool names to always include beyond the built-in always-on set. */
  extraAlwaysOn?: string[];
  /** Replace the built-in always-on set for specialized surfaces. */
  alwaysOn?: Iterable<string>;
}

function selectRankedDynamicTools<T extends RankableTool>(
  dynamic: T[],
  queryTerms: string[],
  slotsLeft: number
): T[] {
  const texts = dynamic.map((tool) => getCachedToolText(tool));
  const termWeight = new Map(
    queryTerms.map((term) => {
      const df = texts.filter((text) => text.includes(term)).length;
      return [term, Math.max(0, Math.log((dynamic.length + 1) / (df + 0.5)))];
    })
  );
  const scored = dynamic.map((tool) => ({ tool, score: scoreTool(tool, queryTerms, termWeight) }));
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, slotsLeft).map((entry) => entry.tool);
}

function partitionTools<T extends RankableTool>(
  tools: T[],
  options: RerankOptions
): { alwaysOn: T[]; dynamic: T[]; slotsLeft: number } | null {
  const { topN = 30, extraAlwaysOn = [], alwaysOn: customAlwaysOn } = options;
  if (tools.length <= topN) return null;

  const baseAlwaysOn = customAlwaysOn ? new Set(customAlwaysOn) : ALWAYS_ON;
  const alwaysOnSet =
    extraAlwaysOn.length > 0 ? new Set([...baseAlwaysOn, ...extraAlwaysOn]) : baseAlwaysOn;

  const alwaysOn: T[] = [];
  const dynamic: T[] = [];
  for (const tool of tools) {
    if (alwaysOnSet.has(tool.name)) alwaysOn.push(tool);
    else dynamic.push(tool);
  }

  const effectiveTopN = Math.max(topN, alwaysOn.length + 8);
  const slotsLeft = Math.max(0, effectiveTopN - alwaysOn.length);
  if (dynamic.length <= slotsLeft) return null;
  return { alwaysOn, dynamic, slotsLeft };
}

/**
 * Rerank `tools` by relevance to `userQuery` and return the top `topN`.
 *
 * Always-on tools are never removed. If the total tool count is already
 * ≤ topN, the original array is returned unchanged.
 *
 * The effective topN is guaranteed to be at least `alwaysOn.length + 8`
 * so that dynamic/MCP tools always have slots available even when many
 * always-on tools are present.
 */
export function rerankTools<T extends RankableTool>(
  userQuery: string,
  tools: T[],
  options: RerankOptions = {}
): T[] {
  const partition = partitionTools(tools, options);
  if (!partition) return tools;

  const queryTerms = extractTerms(userQuery);
  const selected = selectRankedDynamicTools(partition.dynamic, queryTerms, partition.slotsLeft);
  return [...partition.alwaysOn, ...selected];
}
