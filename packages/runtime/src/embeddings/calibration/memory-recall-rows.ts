/**
 * Rows of the memory-recall gate for `run-threshold-calibration.ts`, scored through
 * the production lexical retrieval: the store search that blends FTS relevance,
 * confidence and recency (`memory/memory-store-search.ts`), and the
 * `recall_memories` tool that re-ranks its candidates. No embedding model is
 * involved; the semantic lane of `recall_memories` is not part of this gate.
 * A row fires when the answering memory is among the first five results and
 * scores its reciprocal rank (0 when it is missing from the ten the search returns).
 */

import { MemoryService } from "../../memory/memory-service.js";
import { RecallMemoriesTool } from "../../memory/recall-memories-tool.js";
import { DEFAULT_RECALL_MIN_CONFIDENCE } from "../../memory/types.js";
import {
  MEMORY_RECALL_WORKSPACES,
  type PackQuery,
  type PackWorkspace
} from "./packs-memory-recall.js";
import type { ProvenanceRow } from "./provenance-rows.js";

const DAY_MS = 24 * 60 * 60 * 1000; // @provenance derived
const RESULTS = 10; // @provenance design the gate scores ten results (see header)
const TOP = 5; // @provenance design a row fires in the first five (see header)

function load(service: MemoryService, workspace: PackWorkspace, now: number): void {
  for (const memory of workspace.memories) {
    service.getStore().create({
      workspaceHash: workspace.hash,
      sessionId: "calibration",
      category: memory.category,
      topic: memory.topic,
      content: memory.content,
      confidence: memory.confidence,
      tags: memory.tags,
      createdAt: now - memory.ageDays * DAY_MS
    });
  }
}

function row(gate: string, query: PackQuery, topics: string[]): ProvenanceRow {
  const rank = topics.findIndex((topic) => query.relevant.includes(topic)) + 1;
  return {
    gate,
    text: `${query.kind}: ${query.text}`,
    positive: true,
    ho: query.ho,
    fired: rank > 0 && rank <= TOP,
    score: rank > 0 ? 1 / rank : 0,
    ...(rank === 0 || rank > TOP ? { note: `MISSED rank=${rank || "none"}` } : {})
  };
}

export function memoryRecallRows(): ProvenanceRow[] {
  const service = new MemoryService({ dbPath: ":memory:" });
  try {
    const now = Date.now();
    const rows: ProvenanceRow[] = [];
    for (const workspace of MEMORY_RECALL_WORKSPACES) {
      load(service, workspace, now);
      const tool = new RecallMemoriesTool({ service, workspaceHash: workspace.hash });
      for (const query of workspace.queries) {
        const searched = service.search({
          workspaceHash: workspace.hash,
          searchTerm: query.text,
          minConfidence: DEFAULT_RECALL_MIN_CONFIDENCE,
          maxResults: RESULTS
        });
        rows.push(
          row(
            "memory-recall:search",
            query,
            searched.results.map((memory) => memory.topic)
          )
        );
        const recalled = tool.execute({ query: query.text, maxResults: RESULTS });
        rows.push(
          row(
            "memory-recall:tool",
            query,
            (recalled.memories ?? []).map((memory) => memory.topic)
          )
        );
      }
    }
    return rows;
  } finally {
    service.close();
  }
}
