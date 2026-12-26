// ---------------------------------------------------------------------------
// Documentation sync and repo context map
// ---------------------------------------------------------------------------
export { detectTechStack } from "./docsync/stack-detector.js";
export { getDocSourcesForTech, listAllDocSources } from "./docsync/source-registry.js";
export { HttpDocFetcher, type DocFetcher } from "./docsync/doc-fetcher.js";
export { DocsIndexStore } from "./docsync/docs-index-store.js";
export { DocSnapshotStore, type DocSnapshotStoreOptions } from "./docsync/snapshot-store.js";
export { DocSyncService, type DocSyncServiceOptions } from "./docsync/docsync-service.js";
export {
  compareVersions,
  nearestCompatibleVersion,
  normalizeVersion
} from "./docsync/version-utils.js";
export {
  type DocRegistryEntry,
  type DocRegistryLock,
  type DocSnapshotMetadata,
  type DocSource,
  type DocSyncStatus,
  type DocSyncStatusItem,
  type FetchedDocPage,
  type TechVersion
} from "./docsync/types.js";
export {
  buildRepoContextMap,
  shouldBuildRepoContextMap,
  formatRepoContextMapPrompt
} from "./agent/repo-context-map/index.js";
export type { RepoContextMapInput, RepoContextMapResult } from "./agent/repo-context-map/index.js";
export { DocSyncController, type DocSyncControllerState } from "./docsync/docsync-controller.js";
