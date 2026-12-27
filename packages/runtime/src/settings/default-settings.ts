/** The settings of an installation nobody has changed. */

import { DEFAULT_REQUEST_TIMEOUT_MS } from "@mokun/core";

import { DEFAULT_MAX_CONTEXT_TOKENS } from "../models/context-window-discovery.js";
import {
  DEFAULT_AGENT_MAX_TURNS,
  DEFAULT_PERSONALIZATION,
  type AppSettings
} from "./app-settings.js";

/**
 * The `providerApiKey` of settings nobody typed a key into: local servers that
 * want any bearer get it, but it is not a key the user holds.
 */
export const PLACEHOLDER_PROVIDER_API_KEY = "lm-studio";

export const defaultSettings: AppSettings = {
  themeId: "system",
  maxContextTokens: DEFAULT_MAX_CONTEXT_TOKENS,
  autoDetectContextLength: true,
  autoRefreshModels: true,
  showTokenCounts: true,
  providerUrl: process.env.MOKUN_BASE_URL ?? "",
  providerApiKey: process.env.MOKUN_API_KEY ?? PLACEHOLDER_PROVIDER_API_KEY,
  provider: "",
  requestTimeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
  maxRetries: 2,
  safetyBufferPercent: 10,
  maxTurns: DEFAULT_AGENT_MAX_TURNS,
  // 20MB matches DEFAULT_IMAGE_BUDGET_POLICY; 5MB rejected normal phone photos.
  maxImageSizeMb: 20,
  defaultModel: "",
  docSyncEnabled: false,
  docSyncTech: "",
  mcpEnabled: true,
  cavemanLevel: "off",
  ...DEFAULT_PERSONALIZATION,
  toonOutput: "off",
  toonDelimiter: "comma",
  sessionAutoSave: true,
  sessionPath: "",
  maxContextMessages: 30,
  skillsEnabled: true,
  chatThinkingMode: "auto",
  chatStreamRevealMode: "smooth",
  companionPetEnabled: false,
  mapLookupOnline: true,
  notificationLevel: "all",
  writeReviewMode: "off",
  browserDeveloperMode: false,
  browserSearchEngine: "duckduckgo",
  browserSearchEngineCustomUrl: "",
  designEverywhere: true,
  chatDisabledTools: [],
  chatEnabledTools: [],
  exaEnabled: false,
  autoMemoryEnabled: true,
  chatSpaceMemoryEnabled: false,
  chatSpaceMemoryOffered: false,
  semanticMemoryEnabled: true,
  searchBackend: "duckduckgo",
  braveApiKey: "",
  searxngBaseUrl: "",
  webFetchEngine: "auto",
  donsetchSearch: true,
  // Only commands that change nothing and run no other program: the list also
  // answers where no sandbox contains what it lets through.
  allowedCommands: ["ls", "cat", "echo", "pwd", "grep", "head", "tail", "wc", "cd"],
  shellAutoApprove: false,
  shellOsSandboxMode:
    process.platform === "darwin" || process.platform === "linux" || process.platform === "win32"
      ? "prefer"
      : "off",
  shellSandboxFullNetwork: false,
  shellSandboxLocalServers: true,
  shellSandboxDockerAccess: false,
  shellSandboxFilesystem: "workspace-write",
  modelReliabilityTierOverride: "auto",
  projectKnowledgeEnabled: true,
  projectRerankerEnabled: false,
  npmIgnoreScripts: false,
  customProviders: [],
  enabledModels: [],
  providerOrder: []
};
