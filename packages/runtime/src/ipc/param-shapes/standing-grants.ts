import type { IpcStandingGrantMethods } from "../protocol/standing-grants.js";
import type { ParamShapes } from "./types.js";

export const STANDING_GRANT_PARAM_SHAPES: ParamShapes<IpcStandingGrantMethods> = {
  addAllowedCommands: {
    prefixes: "array",
    "scope?": ["global", "project"],
    "toolCallId?": "id",
    "workspaceRoot?": "string"
  },
  allowMcpTools: { toolNames: "array" },
  listStandingGrants: { "scope?": ["global", "project"], "workspaceRoot?": "string" },
  revokeStandingGrants: {
    grants: "array",
    "scope?": ["global", "project"],
    "workspaceRoot?": "string"
  },
  listProjectOverrides: null
};
