/**
 * PostToolBatch project-hook cluster of applyRegularToolPostEffects: run the
 * configured hook over the compacted tool results and surface either a
 * hard block (caller must break the loop) or additional context.
 */

import type { PostEffectContext } from "./tool-call-post-effects-context.js";

/**
 * Runs the PostToolBatch hook (when configured). Returns `true` when the
 * hook blocked continuation — the caller must break the loop in that case.
 */
/**
 * Result of the PostToolBatch hook. The REASON travels with the verdict because
 * a user-configured hook that ends the run is still a harness stop: the user has
 * to be told why; a reason that only reached the model's history would end the
 * run without a word on screen.
 */
export interface PostToolBatchHookVerdict {
  blocked: boolean;
  reason?: string;
}

export async function runPostToolBatchHook(
  ctx: PostEffectContext
): Promise<PostToolBatchHookVerdict> {
  const { hookRunner, regularCalls, compactedResults, workspaceRoot, history } = ctx;
  if (!hookRunner || regularCalls.length === 0) return { blocked: false };

  const batchHook = await hookRunner.run("PostToolBatch", {
    cwd: workspaceRoot,
    results: compactedResults.map((res) => ({
      tool_call_id: res.id,
      tool_name: res.name,
      content: res.compactedContent
    }))
  });
  if (batchHook.blocked) {
    const reason = batchHook.reason ?? "PostToolBatch hook blocked continuation.";
    history.addMessage({
      role: "system",
      content: `[PROJECT HOOK BLOCKED CONTINUATION]\n${reason}`
    });
    return { blocked: true, reason };
  }
  if (batchHook.additionalContext) {
    history.addMessage({
      role: "system",
      content: `[PROJECT HOOK CONTEXT]\n${batchHook.additionalContext}`
    });
  }
  return { blocked: false };
}
