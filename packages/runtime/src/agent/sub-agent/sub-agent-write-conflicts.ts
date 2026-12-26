/**
 * The write refusals of a general sub-agent: a path the parent already wrote,
 * a repeated append block, a full rewrite of a file this run already changed.
 */

import type {
  ProviderMessage,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import { FULL_FILE_REWRITE_TOOLS, toolCallWritesFiles } from "../../tools/tool-effects.js";
import {
  fingerprintAppendContent,
  parseToolContent,
  parseWriteToolPaths
} from "../turn/tool-call/tool-call-parsing.js";
import { renderBlockedRefusal } from "../policy/steering-render.js";
import { parentAuthoredPath, toolMessage } from "./sub-agent-executor-helpers.js";
import type { SubAgentToolCallContext } from "./sub-agent-tool-call-runner.js";

/**
 * Parent-write conflict, duplicate-append and full-rewrite-of-a-modified-file
 * refusals (general sub-agents only); a full rewrite that passes is claimed for
 * the rest of the turn.
 */
export function refuseConflictingWrite(
  toolCall: ProviderToolCall,
  ctx: SubAgentToolCallContext
): ProviderMessage | undefined {
  const { config, state, filesModifiedInSubAgent, appendFingerprintsInSubAgent } = ctx;
  const { fullRewriteClaimsThisTurn } = ctx;
  const writePaths = parseWriteToolPaths(toolCall.function.name, toolCall.function.arguments);
  const targetPath = writePaths[0];
  const conflictPath = writePaths.find((candidate) =>
    parentAuthoredPath(config.parentFilesModifiedThisSession, candidate)
  );
  if (
    state.type === "general" &&
    conflictPath &&
    toolCallWritesFiles(toolCall.function.name, toolCall.function.arguments)
  ) {
    return toolMessage(
      toolCall.id,
      renderBlockedRefusal({
        code: "sub_agent_parent_modified",
        body:
          `Parent already modified \`${conflictPath}\` this session. ` +
          "Do not write this path from the sub-agent. Re-read with workspace_read to see the parent's version, " +
          "then leave the file alone or report the conflict so the parent can apply any remaining change."
      })
    );
  }

  if (state.type === "general" && targetPath && toolCall.function.name === "workspace_append") {
    const fingerprint = fingerprintAppendContent(parseToolContent(toolCall.function.arguments));
    if (fingerprint && appendFingerprintsInSubAgent.get(targetPath)?.has(fingerprint)) {
      return toolMessage(
        toolCall.id,
        renderBlockedRefusal({
          code: "sub_agent_duplicate_append",
          body:
            `Duplicate workspace_append refused for \`${targetPath}\`. ` +
            "This exact append block was already saved in this sub-agent. Do not append it again. " +
            "If the file is corrupted, use workspace_create for a clean full-file repair or workspace_replace for a targeted fix."
        })
      );
    }
  }

  const previousTool = targetPath
    ? (filesModifiedInSubAgent.get(targetPath) ?? fullRewriteClaimsThisTurn.get(targetPath))
    : undefined;
  const isAppendRepairRewrite =
    previousTool === "workspace_append" && !fullRewriteClaimsThisTurn.has(targetPath ?? "");
  const rewritesFile =
    state.type === "general" && targetPath && FULL_FILE_REWRITE_TOOLS.has(toolCall.function.name);
  if (rewritesFile && previousTool && !isAppendRepairRewrite) {
    return toolMessage(
      toolCall.id,
      renderBlockedRefusal({
        code: "sub_agent_rewrite_after_edit",
        body:
          `\`${targetPath}\` was already modified in this sub-agent via ${previousTool}. ` +
          "Do not rebuild or overwrite it from scratch. Read only to verify, then append missing sections, make a targeted replace/edit, or run verification."
      })
    );
  }
  if (rewritesFile) fullRewriteClaimsThisTurn.set(targetPath, toolCall.function.name);
  return undefined;
}
