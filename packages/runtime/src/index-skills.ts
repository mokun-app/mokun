// ---------------------------------------------------------------------------
// Skill system — Agent Skills spec compatible plugin infrastructure
// ---------------------------------------------------------------------------
export { deriveSkillIdentity } from "./utils/skill-identity.js";
export {
  SkillService,
  getGlobalSkillsDir,
  getMokunGlobalSkillsInstallDir,
  getMokunGlobalChatSkillsInstallDir,
  getProjectSkillsInstallDir,
  getProjectChatSkillsInstallDir,
  getGlobalSkillDiscoveryDirs,
  PROJECT_SKILL_REL_DIRS,
  installSkillPackage,
  deleteSkillPackage,
  exportSkillPackage,
  buildSkillFileTree,
  readSkillFileContent,
  searchRegistrySkills,
  getRegistrySkillDetail,
  installSkillFromRegistry,
  reviewSkillPackage,
  DEFAULT_SKILL_SETTINGS,
  parseFrontmatter,
  parseFrontmatterDocument,
  claudePluginConfigFiles,
  sortSkillsByPriority,
  injectSkills,
  resolveSlashCommand,
  listSkills
} from "./skills/index.js";
export type {
  Skill,
  SkillAsset,
  SkillSource,
  SkillPriority,
  SkillSettings,
  SkillInjectionResult,
  SkillInstallResult,
  SkillDeleteResult,
  SkillExportResult,
  SkillFileNode,
  SkillFileContent,
  RegistrySkillSummary,
  RegistrySkillDetail,
  RegistrySkillAudit,
  RegistrySearchResult,
  RegistryInstallResult,
  SkillInstallReview,
  SkillInstallReviewFinding
} from "./skills/index.js";
export {
  installClaudePlugin,
  listClaudeCodePlugins,
  listMokunPlugins,
  previewClaudePlugin,
  setMokunPluginHooks,
  uninstallMokunPlugin
} from "./skills/registry/claude-plugin-installer.js";
export {
  addClaudeMarketplace,
  listClaudeMarketplaces,
  removeClaudeMarketplace
} from "./skills/registry/claude-marketplaces.js";
export { checkClaudePluginUpdates } from "./skills/registry/claude-plugin-updates.js";
export type { AppConnectorState, AppStatusSnapshot } from "./app-help/app-status.js";
