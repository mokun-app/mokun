// ---------------------------------------------------------------------------
// Memory artifacts system — persistent knowledge across sessions
// ---------------------------------------------------------------------------
export { scheduleMemoryMaintenance } from "./memory/memory-maintenance.js";
export { memoryRowsOfHash } from "./memory/memory-store-rescope.js";
export {
  MemoryService,
  type MemoryServiceOptions,
  MemoryStore,
  type MemoryStoreOptions,
  MemoryQuery,
  type SearchResult,
  type ContextMemoryResult,
  MemoryCompactor,
  ExtractMemoryTool,
  type ExtractMemoryToolResult,
  extractMemoryToolParams,
  RecallMemoriesTool,
  type RecallMemoriesToolResult,
  recallMemoriesToolParams
} from "./memory/index.js";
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
  MemoryContextInjection,
  ContradictionAlert,
  StaleMemory
} from "./memory/types.js";

export {
  idleFolderIndexProgress,
  planFolderIndex,
  type FolderIndexPlan,
  type FolderIndexProgress,
  type FolderIndexReason,
  type FolderIndexStage,
  ProjectKnowledgeFreshnessService,
  type ProjectKnowledgeFreshnessOptions,
  openKnowledgeIndex,
  type KnowledgeIndex,
  type KnowledgeSearchOptions,
  type ProjectKnowledgeIndexOptions,
  measureKnowledgeFootprint,
  type KnowledgeFootprint,
  type KnowledgeSourceFootprint,
  type ProjectKnowledgeRerankerConfig,
  type ProjectKnowledgeRetrievalConfig,
  type ProjectKnowledgeSearchResult,
  type ProjectKnowledgeSource,
  type ProjectKnowledgeSourceKind,
  type ProjectKnowledgeStatus,
  type ProjectKnowledgeSyncOptions
} from "./project-knowledge/index.js";

export {
  type EmbedOptions,
  type EmbeddingKind,
  type EmbeddingProvider,
  type EmbeddingDtype,
  LocalEmbeddingProvider,
  getLocalEmbeddingProvider,
  EMBEDDING_POST_USE_BACKFILL_DELAY_MS,
  isSemanticMemoryEnabled,
  resolveEmbeddingDtype
} from "./embeddings/index.js";

export { memoryOfferChoice, memoryOfferRequest } from "./memory/memory-offer.js";
export type { MemoryOfferVerdict } from "./tools/definitions/handlers/memory-tool-handlers.js";
export {
  MemoryContextInjector,
  type MemoryInjectionConfig,
  type MemoryInjectionResult,
  type MemoryProjectScope
} from "./memory/memory-context-injector.js";
export {
  normalizeMemoryLinkIds,
  selectMemoriesPreferringPrimary,
  isForeignMemoryWorkspace,
  MAX_MEMORY_LINKS
} from "./memory/memory-link-scope.js";
export { LEGACY_UNSCOPED_WORKSPACE_HASH } from "./memory/workspace-scope.js";
export { MemoryConsolidator } from "./memory/memory-consolidator.js";
export {
  MEMORY_NEAR_DUPLICATE_SIMILARITY,
  MEMORY_RELATED_SIMILARITY
} from "./memory/memory-embedding-service.js";
