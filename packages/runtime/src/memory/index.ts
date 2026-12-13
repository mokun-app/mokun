/**
 * Memory artifacts system — barrel exports.
 *
 * Provides persistent, compact knowledge storage across sessions with quality controls.
 */

export type {
  MemoryCategory,
  MemorySource,
  MemoryState,
  MemoryRecord,
  CreateMemoryInput,
  UpdateMemoryInput,
  MemoryFilters,
  MemorySearchQuery,
  CompactionResult,
  CompactionOptions,
  MemoryContextInjection,
  ContradictionAlert,
  StaleMemory
} from "./types.js";

export { MemoryStore, type MemoryStoreOptions } from "./memory-store.js";
export { MemoryService, type MemoryServiceOptions } from "./memory-service.js";
export { MemoryQuery, type SearchResult, type ContextMemoryResult } from "./memory-query.js";
export {
  MemoryEmbeddingService,
  type MemoryEmbeddingStatus,
  MEMORY_NEAR_DUPLICATE_SIMILARITY,
  MEMORY_RELATED_SIMILARITY
} from "./memory-embedding-service.js";
export { MemoryCompactor, type CompactionConfig } from "./memory-compactor.js";
export {
  ExtractMemoryTool,
  type ExtractMemoryToolResult,
  extractMemoryToolParams
} from "./extract-memory-tool.js";
export {
  RecallMemoriesTool,
  type RecallMemoriesToolResult,
  recallMemoriesToolParams
} from "./recall-memories-tool.js";
