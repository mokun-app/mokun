export { openKnowledgeIndex } from "./open-knowledge-index.js";
export type {
  KnowledgeIndex,
  KnowledgeSearchOptions,
  KnowledgeSyncOptions
} from "./project-knowledge-index-types.js";
export {
  ProjectKnowledgeIndex,
  type ProjectKnowledgeIndexOptions,
  type ProjectKnowledgeRerankerConfig,
  type ProjectKnowledgeRetrievalConfig,
  type ProjectKnowledgeSearchResult,
  type ProjectKnowledgeSource,
  type ProjectKnowledgeSourceBreakdown,
  type ProjectKnowledgeSourceKind,
  type ProjectKnowledgeSourceStatus,
  type ProjectKnowledgeStatus,
  type ProjectKnowledgeSyncOptions
} from "./project-knowledge-index.js";

export { ProjectKnowledgeFreshnessService } from "./project-knowledge-freshness.js";
export type { ProjectKnowledgeFreshnessOptions } from "./project-knowledge-freshness-options.js";

export {
  FolderIndexProgressTracker,
  idleFolderIndexProgress
} from "./project-knowledge-progress.js";
export type {
  FolderIndexBudget,
  FolderIndexProgress,
  FolderIndexReason,
  FolderIndexStage
} from "./project-knowledge-progress-types.js";

export { measureKnowledgeFootprint } from "./project-knowledge-footprint.js";
export type {
  KnowledgeBudgetEntry,
  KnowledgeBudgetLevel,
  KnowledgeBudgetOverrides,
  KnowledgeBudgetScope,
  KnowledgeBudgetVerdict,
  KnowledgeFamilyBytes,
  KnowledgeFootprint,
  KnowledgeFootprintFamily,
  KnowledgeOrphans,
  KnowledgeSourceFootprint,
  KnowledgeTableBytes
} from "./project-knowledge-types.js";
export { planFolderIndex, type FolderIndexPlan } from "./project-knowledge-plan.js";
