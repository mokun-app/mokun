/**
 * Read-only memory search for `mokun_search_memory`: the memory service on
 * the app's own `memories.db` (a CLI process and the GUI may open it at the
 * same time — the store sets a busy timeout), keyword search per scope, no
 * writes, closed after every call. Scopes: exactly the caller's workspace
 * hashes — no workspace is read implicitly.
 */
import { existsSync } from "node:fs";

import { MemoryService } from "../memory/memory-service.js";
import type { MemoryRecord } from "../memory/types.js";

export interface MokunMemoryHit {
  id: string;
  topic: string;
  content: string;
  category: string;
  confidence: number;
  updatedAt: string;
}

export interface MemorySearchInput {
  dbPath: string;
  /** The workspace hashes to search. */
  workspaceHashes: readonly string[];
  query: string;
  maxResults: number;
}

function toHit(record: MemoryRecord): MokunMemoryHit {
  return {
    id: record.id,
    topic: record.topic,
    content: record.content,
    category: record.category,
    confidence: Math.round(record.confidence * 100) / 100,
    updatedAt: new Date(record.lastValidatedAt || record.createdAt).toISOString()
  };
}

export function searchMemoriesReadOnly(input: MemorySearchInput): MokunMemoryHit[] {
  // No database yet: nothing was ever remembered — do not create one.
  if (!existsSync(input.dbPath)) return [];
  const service = new MemoryService({ dbPath: input.dbPath });
  try {
    const scopes = [...new Set(input.workspaceHashes)];
    const seen = new Set<string>();
    const hits: MokunMemoryHit[] = [];
    // Round-robin over scopes so one busy workspace cannot crowd out the others.
    const perScope = scopes.map(
      (workspaceHash) =>
        service.search({
          workspaceHash,
          searchTerm: input.query,
          maxResults: input.maxResults,
          // Liveness is the record state, not confidence (same as the GUI list).
          minConfidence: 0
        }).results
    );
    for (let rank = 0; hits.length < input.maxResults; rank++) {
      const row = perScope.map((results) => results[rank]).filter((r) => r !== undefined);
      if (row.length === 0) break;
      for (const record of row) {
        if (seen.has(record.id) || hits.length >= input.maxResults) continue;
        seen.add(record.id);
        hits.push(toHit(record));
      }
    }
    return hits;
  } finally {
    service.close();
  }
}
