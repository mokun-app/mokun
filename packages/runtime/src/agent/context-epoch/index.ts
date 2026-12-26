export {
  CONTEXT_EPOCH_JOIN,
  UNAVAILABLE,
  isUnavailable,
  type ContextSnapshot,
  type ContextSource,
  type ContextSourceKey,
  type InitializeResult,
  type LoadResult,
  type ReconcileResult,
  type ReplaceResult,
  type Unavailable
} from "./types.js";
export { defineContextSource, valuesEqual } from "./source.js";
export { ContextSourceRegistry, createContextSourceRegistry } from "./registry.js";
export {
  createEmptyContextSnapshot,
  initializeContextEpoch,
  reconcileContextEpoch,
  replaceContextEpoch,
  type ReconcileOptions
} from "./reconcile.js";
export {
  ContextEpochController,
  createContextEpochController,
  type AdmitAtBoundaryResult,
  type ContextUpdateSink
} from "./controller.js";
export {
  CONTEXT_EPOCH_PERSIST_SCHEMA_VERSION,
  isPersistedContextEpoch,
  type PersistedContextEpoch
} from "../../sessions/context-epoch-persist.js";
export { AmbientInputStore, createDefaultContextSourceRegistry } from "./default-registry.js";
export type {
  ContextEpochAmbientInputs,
  ContextEpochEnvInput,
  ContextEpochSurface
} from "./ambient-inputs.js";
export {
  MOKUN_DATE_KEY,
  calendarDateInTimeZone,
  formatDateDisplay,
  loadDateSourceValue,
  type DateSourceValue
} from "./sources/date.js";
export { MOKUN_CHAT_FOLDER_KEY, type ChatFolderFacts } from "./sources/chat-folder.js";
export { MOKUN_ENV_KEY, type EnvSourceValue } from "./sources/env.js";
export { MOKUN_INSTRUCTIONS_KEY, type InstructionsSourceValue } from "./sources/instructions.js";
export {
  MOKUN_PERSONALIZATION_KEY,
  type PersonalizationSourceValue
} from "./sources/personalization.js";
export {
  MOKUN_SKILL_CATALOG_KEY,
  type SkillCatalogEntry,
  type SkillCatalogSourceValue
} from "./sources/skill-catalog.js";
