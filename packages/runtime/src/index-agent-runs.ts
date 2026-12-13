// Public exports of the agent-run planes: draft, dry run, permission catalog, grant
// descriptions and suggestions, trigger wording.
export { mcpToolHint, type McpToolHint } from "./tools/mcp-tool-policy.js";
export {
  alwaysAllowRule,
  createDryRunMiddleware,
  describeDryRunCall,
  dryRunAccess,
  literalRulePath,
  type DryRunNote,
  type DryRunSession
} from "./agent/agent-runs/dry-run.js";
export {
  isDryRunCallApproved,
  type DryRunMcpAnswer,
  type DryRunMcpAsk,
  type DryRunMcpQuestion
} from "./agent/agent-runs/dry-run-mcp.js";
export {
  classifyAllowedRead,
  grantSuggestions,
  withAllowedRead,
  type AllowedRead,
  type AllowedReadHits
} from "./agent/agent-runs/grant-suggestions.js";
export {
  describeTrigger,
  previewTrigger,
  withTriggerSummary,
  type AgentTriggerWire,
  type TriggerPreview
} from "./agent/agent-runs/trigger-summary.js";
export {
  buildPermissionCatalog,
  PERMISSION_FAMILIES,
  type PermissionCatalogFamilyWire,
  type PermissionCatalogServerWire,
  type PermissionCatalogToolWire,
  type AgentToolAccess
} from "./agent/agent-runs/permission-catalog.js";
export {
  FOLDER_PROBLEM_TEXT,
  folderPathProblem,
  globFolderProblem,
  ruleFolderProblem,
  type FolderPathProblem
} from "./agent/agent-runs/folder-scope.js";
export { mcpBaselineRules } from "./agent/agent-runs/mcp-baseline.js";
export { agentsTray, withAgentsTray } from "./agent/agent-runs/tray-summary.js";
export {
  describeAgentGrants,
  familyOfTools,
  grantKindLabel,
  toolKindLabel,
  type AgentGrantsDescription,
  type GrantItemWire
} from "./agent/agent-runs/grant-summary.js";
export {
  draftAgentFromDescription,
  parseAgentDraft,
  type AgentDraft,
  type AgentDraftCatalog,
  type AgentDraftResult,
  type AgentDraftWarning
} from "./agent/agent-runs/agent-draft.js";
export {
  scriptFilesHash,
  skillContentHash,
  type AgentTrustContent
} from "./agent/agent-runs/agent-trust-content.js";
export {
  agentNeedsTrust,
  agentTrustSubjectOfInput,
  canonicalPathKey,
  computeAgentTrustDigest,
  recordAgentTrust,
  resolveAgentTrust,
  type AgentTrustState,
  type AgentTrustStatus,
  type AgentTrustSubject
} from "./agent/agent-runs/agent-trust.js";
export {
  isUnattendedStart,
  runNotifies,
  type RunLaneFacts,
  type StartWaitReason
} from "./agent/agent-runs/run-policy.js";
export { blockIsRetried, didNotRunOf, type DidNotRun } from "./agent/agent-runs/due-policy.js";
export {
  resolveModelServingSlots,
  servingEndpointKey,
  servingLane,
  type ModelServingSlots,
  type ServingLane
} from "./provider/serving-slots.js";
export { suggestAgentHandle } from "./agent/agent-runs/agent-handle.js";
export type { AgentDidNotRunWire, AgentRunEndWire } from "./ipc/protocol/agents.js";
