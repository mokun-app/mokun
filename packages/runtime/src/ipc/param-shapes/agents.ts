import type { IpcAgentMethods } from "../../agent/agent-runs/agents-ipc-wire.js";
import type { ParamShapes } from "./types.js";

const WRITE_SCOPES = ["project", "user"] as const;

export const AGENTS_PARAM_SHAPES: ParamShapes<IpcAgentMethods> = {
  listAgents: { "projectId?": "string", "allProjects?": "boolean", "locale?": "string" },
  saveAgent: {
    scope: WRITE_SCOPES,
    "projectId?": "string",
    definition: "object",
    "expectedDigest?": "string",
    "create?": "boolean"
  },
  moveAgent: { name: "id", from: "object", to: "object" },
  deleteAgent: { scope: WRITE_SCOPES, "projectId?": "string", name: "id" },
  runAgent: {
    name: "id",
    "projectId?": "string",
    "extraText?": "string",
    "test?": "boolean",
    "dryRun?": "boolean",
    "external?": "boolean",
    "attachments?": "array",
    "fromSessionId?": "id",
    "definition?": "object",
    "scope?": WRITE_SCOPES
  },
  listAgentRuns: { name: "id", "projectId?": "string" },
  addAgentGrant: { name: "id", scope: WRITE_SCOPES, "projectId?": "string", rule: "id" },
  trustAgentDefinition: { name: "id", "projectId?": "string", digest: "id" },
  listAgentInbox: {
    "projectId?": "string",
    filter: ["all", "unread", "problems"] as const,
    "limit?": "int"
  },
  setAgentPaused: { name: "id", scope: WRITE_SCOPES, "projectId?": "string", paused: "boolean" },
  setAgentsPaused: { paused: "boolean" },
  checkAgent: { name: "id", "projectId?": "string" },
  getChatAgentSeed: { sessionId: "id" },
  listAgentTemplates: { "locale?": "string" },
  draftAgent: { text: "string", "projectId?": "string", "locale?": "string", "model?": "object" },
  previewAgentTrigger: { trigger: "object", "count?": "int", "locale?": "string" },
  describeAgentGrants: {
    grants: "array",
    "saved?": "array",
    "locale?": "string",
    "lastUsed?": "object"
  },
  editAgentGrants: { grants: "array", change: "object" },
  listScheduledWorkspaces: { paths: "array", "slots?": "int" },
  getAgentsStatus: null,
  getModelServingSlots: { provider: "id", model: "id" },
  suggestAgentName: { title: "string", "projectId?": "string", "handle?": "string" }
};
