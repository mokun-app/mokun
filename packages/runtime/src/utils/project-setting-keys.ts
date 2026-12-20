/**
 * Which keys of a project's `.mokun/settings.json` apply from a repository's
 * own file: harmless preferences always, keys that weaken a security plane
 * only under Mokun's seal (`settings-persistence.ts`). Every AppSettings key
 * sits in exactly one layer (`settings-layers.inventory.test.ts`).
 */

import type { AppSettings } from "../agent/theme.js";

/**
 * Lists a project keeps for itself, with no app-wide counterpart: what it
 * switches off of the app's connectors and skills. They only narrow what the
 * project offers.
 */
export const PROJECT_ONLY_SETTING_KEYS = [
  "disabledMcpServers",
  "disabledSkills"
] as const satisfies ReadonlyArray<keyof AppSettings>;

/**
 * Harmless per-workspace preferences a repository may ship in
 * `.mokun/settings.json`: none of them weakens a security plane or widens what
 * the agent can reach.
 */
export const PROJECT_SAFE_SETTING_KEYS = [
  "activeSessionId",
  "autoRefreshModels",
  "chatSpaceMemoryOffered",
  "chatThinkingMode",
  "chatThinkingModeByModel",
  "docSyncTech",
  ...PROJECT_ONLY_SETTING_KEYS,
  "maxConcurrentSubAgents",
  "maxTurns",
  "modelReliabilityTierOverride",
  "projectKnowledgeEnabled",
  "projectRerankerEnabled"
] as const satisfies ReadonlyArray<keyof AppSettings>;

/**
 * Keys that weaken a security plane or widen reach (shell sandbox / approval /
 * network, allowlists, write review, MCP, skills, sub-agents, memory links and
 * writes, supply-chain limits). A project file's value applies only when it
 * carries Mokun's own seal (`settings-persistence.ts`); when unsure, a new key
 * belongs here.
 */
export const USER_CONSENT_SETTING_KEYS = [
  "allowedCommands",
  "autoMemoryEnabled",
  "chatSpaceMemoryEnabled",
  "docSyncEnabled",
  "mcpEnabled",
  "memoryLinks",
  "npmIgnoreScripts",
  "shellAutoApprove",
  "shellOsSandboxMode",
  "shellSandboxDockerAccess",
  "shellSandboxFilesystem",
  "shellSandboxFullNetwork",
  "shellSandboxLocalServers",
  "skillsEnabled",
  "subAgentModel",
  "subAgentProvider",
  "subAgentsEnabled",
  "writeReviewMode"
] as const satisfies ReadonlyArray<keyof AppSettings>;
