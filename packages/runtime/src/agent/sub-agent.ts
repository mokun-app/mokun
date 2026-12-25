/**
 * Sub-agent creation and management facade.
 */

export {
  type SubAgentType,
  type ModelSelectionResult,
  type ToolDescriptor,
  type SubAgentConfig,
  type SubAgentState,
  type SubAgentEventHandler
} from "./sub-agent/types.js";

export { getStaticSubAgentPrompt, getDynamicSubAgentContext } from "./sub-agent/prompts.js";

export { generateSubAgentName } from "./presentation/name-generator.js";

export {
  createSubAgent,
  createSubAgentSession,
  runSubAgentSession
} from "./sub-agent/sub-agent-executor.js";
