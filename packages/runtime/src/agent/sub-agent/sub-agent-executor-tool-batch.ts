import type {
  ProviderMessage,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import { executeToolCallsWithScheduler } from "../turn/tool-call/tool-executor.js";
import {
  executeSubAgentToolCall,
  type SubAgentAirlockProfile
} from "./sub-agent-tool-call-runner.js";
import {
  buildWriteLedgerMessage,
  collectSuccessfulWrites,
  isPreviewedCall
} from "./sub-agent-write-tracking.js";
import { parseWriteToolPaths } from "../turn/tool-call/tool-call-parsing.js";
import type { SubAgentEventHandler } from "./types.js";
import type { SubAgentSession } from "./sub-agent-executor.js";

/** Runs one turn's tool calls through the shared scheduler and the sub-agent call runner. */
export function executeToolBatch(
  session: SubAgentSession,
  airlockProfile: SubAgentAirlockProfile,
  toolCalls: ProviderToolCall[],
  onEvent?: SubAgentEventHandler
): Promise<ProviderMessage[]> {
  const { config, state, executableTools } = session;
  const fullRewriteClaimsThisTurn = new Map<string, string>();
  return executeToolCallsWithScheduler(
    toolCalls,
    (toolCall) =>
      executeSubAgentToolCall(toolCall, {
        config,
        state,
        executableTools,
        filesModifiedInSubAgent: session.filesModified,
        appendFingerprintsInSubAgent: session.appendFingerprints,
        fullRewriteClaimsThisTurn,
        airlockProfile,
        ...(onEvent ? { onEvent } : {}),
        ...(config.recordGuardBlock ? { recordGuardBlock: config.recordGuardBlock } : {})
      }),
    undefined,
    { isMcpToolReadOnly: (toolName) => executableTools.get(toolName)?.readOnly === true }
  );
}

/** Reports what actually ran so the parent can book verification evidence under this sub-agent's id, then appends the write ledger. */
export function bookToolResults(
  session: SubAgentSession,
  toolCalls: ProviderToolCall[],
  toolResults: ProviderMessage[],
  writtenThisRun: Set<string>
): void {
  const { config, state } = session;
  if (config.onToolResults) {
    // A previewed check ran nothing: it is no evidence.
    config.onToolResults(
      toolCalls.flatMap((tc, index) => {
        const result = toolResults[index];
        if (result && isPreviewedCall(result)) return [];
        const content = typeof result?.content === "string" ? result.content : "";
        return [{ name: tc.function.name, content }];
      }),
      state.id
    );
  }

  const successfulWrites = collectSuccessfulWrites(
    toolCalls,
    toolResults,
    session.filesModified,
    session.appendFingerprints
  );
  for (const write of successfulWrites) writtenThisRun.add(write.path);
  for (const [index, tc] of toolCalls.entries()) {
    const result = toolResults[index];
    if (!result || !isPreviewedCall(result)) continue;
    for (const path of parseWriteToolPaths(tc.function.name, tc.function.arguments)) {
      session.previewedPaths.add(path);
    }
  }
  if (successfulWrites.length > 0) {
    session.messages.push(buildWriteLedgerMessage(successfulWrites));
  }
}
