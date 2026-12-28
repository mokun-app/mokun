import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { WORKSPACE_READ_TOOL_SCHEMAS } from "./workspace-read-tool-schemas.js";
import { WORKSPACE_QA_TOOL_SCHEMAS } from "./workspace-qa-tool-schemas.js";
import { ARTIFACT_INSPECT_TOOL_SCHEMAS } from "./artifact-inspect-tool-schemas.js";
import { ARTIFACT_CREATE_TOOL_SCHEMAS } from "./artifact-create-tool-schemas.js";
import { ARTIFACT_MANAGE_TOOL_SCHEMAS } from "./artifact-manage-tool-schemas.js";
import { ARTIFACT_FRONTDOOR_TOOL_SCHEMAS } from "./artifact-frontdoor-tool-schemas.js";
import { WORKSPACE_WRITE_TOOL_SCHEMAS } from "./workspace-write-tool-schemas.js";
import { CHECKPOINT_TOOL_SCHEMAS } from "./checkpoint-tool-schemas.js";
import { DEBUG_TOOLS } from "./debug-tools.js";
import { NOTEBOOK_TOOL_SCHEMAS } from "./notebook-tool-schemas.js";

export const FILE_TOOLS: ProviderToolDefinition[] = [
  ...WORKSPACE_READ_TOOL_SCHEMAS,
  ...WORKSPACE_QA_TOOL_SCHEMAS,
  ...ARTIFACT_INSPECT_TOOL_SCHEMAS,
  ...ARTIFACT_CREATE_TOOL_SCHEMAS,
  ...ARTIFACT_MANAGE_TOOL_SCHEMAS,
  ...ARTIFACT_FRONTDOOR_TOOL_SCHEMAS,
  ...WORKSPACE_WRITE_TOOL_SCHEMAS,
  ...NOTEBOOK_TOOL_SCHEMAS,
  ...DEBUG_TOOLS,
  ...CHECKPOINT_TOOL_SCHEMAS
];
