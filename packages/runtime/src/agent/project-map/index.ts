export {
  PROJECT_MAP_JSON_REL,
  PROJECT_MAP_MD_REL,
  createEmptyProjectMap,
  type ProjectMap,
  type ProjectMapEntry,
  type ProjectMapEntryStatus,
  type ProjectMapConventions,
  type ProjectMapPackage
} from "./types.js";

export { normalizeProjectPath } from "./path-roles.js";

export {
  getStackProfile,
  inferRoleForStack,
  STACK_PROFILES,
  type StackProfile
} from "./stack-profiles.js";

export { detectWorkspaceStack, detectPackageStack } from "./stack-detection.js";

export { discoverMonorepoPackages, packageForPath } from "./monorepo-discovery.js";

export {
  packageRoleKey,
  packageRootForPath,
  resolveCanonicalPath,
  findEntryByScopedRole,
  prefixProfilePath
} from "./project-map-scope.js";

export {
  applyStackProfile,
  applyStackProfileForPackage,
  mergePackageLists
} from "./project-map-profiles.js";

export { entryFromPath } from "./project-map-entries.js";

export {
  loadProjectMap,
  saveProjectMap,
  projectMapExists,
  syncProjectMapFromDisk,
  markPathsAfterWrites,
  findEntryByPath,
  upsertEntry
} from "./project-map-store.js";

export {
  shouldEnableProjectMap,
  ensureProjectMap,
  refreshProjectMap,
  formatProjectMapPrompt
} from "./project-map-bootstrap.js";

export { validateProjectMapWrite } from "./project-map-guards.js";

export {
  runProjectMapConsistencyCheck,
  formatConsistencyReport,
  type ProjectMapConsistencyIssue
} from "./project-map-consistency.js";

export { handleProjectMapTool } from "./project-map-tool.js";

export { renderProjectMapMarkdown } from "./render-markdown.js";
