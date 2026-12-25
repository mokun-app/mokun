/**
 * Skill system — Agent Skills spec compatible plugin infrastructure.
 *
 * Skills are Markdown files with YAML frontmatter (SKILL.md) that extend
 * the agent's capabilities. They are discovered and loaded, and a loaded
 * body is written into the conversation once (`skill-history.ts`).
 *
 * Usage:
 *   const service = new SkillService(settings, baseDir).discover();
 *   const bodies = service.renderActiveBodies();
 *   const result = service.resolveSlash("/design");
 */

export { SkillService } from "./service.js";
export { getGlobalSkillsDir } from "../utils/skill-paths.js";
export type { ActiveSkillSnapshot } from "./types.js";
export {
  getMokunGlobalSkillsInstallDir,
  getMokunGlobalChatSkillsInstallDir,
  getProjectSkillsInstallDir,
  getProjectChatSkillsInstallDir,
  getGlobalSkillDiscoveryDirs,
  PROJECT_SKILL_REL_DIRS,
  HOME_SKILL_REL_DIRS
} from "../utils/skill-paths.js";
export {
  installSkillPackage,
  deleteSkillPackage,
  findSkillRoot,
  normalizeSkillDirName
} from "./skill-installer.js";
export type { SkillInstallResult, SkillDeleteResult } from "./skill-installer.js";
export { exportSkillPackage } from "./skill-exporter.js";
export type { SkillExportResult } from "./skill-exporter.js";
export { searchRegistrySkills, getRegistrySkillDetail } from "./registry/skills-sh-client.js";
export { installSkillFromRegistry } from "./registry/registry-installer.js";
export { reviewSkillPackage } from "./registry/skill-install-review.js";
export { parseGitHubRepoSource } from "./registry/github-repo-fetch.js";
export type {
  RegistrySkillSummary,
  RegistrySkillDetail,
  RegistrySkillAudit,
  RegistrySearchResult,
  RegistryInstallResult,
  SkillInstallReview,
  SkillInstallReviewFinding
} from "./registry/types.js";
export {
  ensureSkillOutputDirs,
  isSkillOutputPath,
  listSkillOutputFiles,
  skillOutputHasFiles,
  skillOutputRelPath,
  SKILL_OUTPUT_DIR,
  SKILL_OUTPUT_TMP_DIR
} from "./skill-output-paths.js";
export {
  buildSkillWorkspacePolicy,
  isMokunManagedArtifactPath,
  isSkillVisualDeliverablePath,
  shouldBlockSkillArtifactWrite,
  shouldBlockSkillOffScopeDeliverableWrite,
  shouldBlockSkillPackageWrite,
  suggestSkillOutputDeliverablePath
} from "./skill-workspace-policy.js";
export type { SkillWorkspacePolicy } from "./skill-workspace-policy.js";
export { buildSkillFileTree, readSkillFileContent } from "./skill-files.js";
export type { SkillFileNode, SkillFileContent } from "./skill-files.js";
export { parseFrontmatter, parseFrontmatterDocument } from "./frontmatter-parser.js";
export { sortSkillsByPriority } from "./skill-priority.js";
export { claudePluginConfigFiles } from "./claude-plugin-skills.js";
export { injectSkills } from "./injector.js";
export { resolveSkillInjectAssetsMode, parseInjectAssets } from "./skill-inject-policy.js";
export { resolveSlashCommand, listSkills } from "./slash-handler.js";
export { DEFAULT_SKILL_SETTINGS } from "./types.js";
export type {
  Skill,
  SkillAsset,
  SkillSource,
  SkillPriority,
  SkillSettings,
  SkillInjectionResult,
  SkillInjectAssetsMode
} from "./types.js";
