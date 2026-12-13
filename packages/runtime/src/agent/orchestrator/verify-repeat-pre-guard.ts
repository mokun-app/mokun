/**
 * A passing workspace_browser_verify of a page is answered from the cached
 * result while nothing was written since: the same check on the same bytes
 * cannot say anything new. A write anywhere in the workspace (tool, shell
 * effect, sub-agent — the file ledger's generations) retires the cache and the
 * pass count, so edit → verify cycles never read as a loop.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { outcomeFromVerificationResult } from "../evidence/verification-evidence.js";
import type { LoopTurnContext } from "./loop-turn-context.js";
import type { GuardExecutionState } from "./tool-call-pre-guards-types.js";
import { truncate } from "../../utils/text-utils.js";
import type { PolicyRefusal } from "../steering-render.js";
import { parseNormalizedToolArguments } from "../../tools/tool-arg-normalize.js";

/** What the last passing run of one page + argument set returned, and the workspace state it saw. */
export interface VerifyPassRecord {
  writeEpoch: number;
  passes: number;
  result: string;
}

/** @provenance cap — size of the replayed result in the cached answer */
const CACHED_RESULT_CHARS = 1_500;

/** The page and arguments a verify call asked for; null for a URL target (server state is not tracked). */
function verifyCallKey(toolCall: ProviderToolCall): { key: string; htmlPath: string } | null {
  if (toolCall.function.name !== "workspace_browser_verify") return null;
  const args = parseNormalizedToolArguments(toolCall.function.arguments ?? "", {
    toolName: toolCall.function.name
  });
  const htmlPath = typeof args.html_path === "string" ? args.html_path.trim() : "";
  if (!htmlPath) return null;
  const ordered = Object.keys(args)
    .sort()
    .map((name) => [name, args[name]]);
  return { key: JSON.stringify(ordered), htmlPath };
}

/** Book a verify result: a pass on an unchanged tree counts up, a changed tree starts over. */
export function recordVerifyPass(
  loopCtx: LoopTurnContext,
  toolCall: ProviderToolCall,
  result: string
): void {
  const call = verifyCallKey(toolCall);
  if (!call) return;
  if (outcomeFromVerificationResult(result).outcome !== "pass") {
    loopCtx.verifyPasses.delete(call.key);
    return;
  }
  const epoch = loopCtx.writeEpoch();
  const previous = loopCtx.verifyPasses.get(call.key);
  loopCtx.verifyPasses.set(call.key, {
    writeEpoch: epoch,
    passes: previous && previous.writeEpoch === epoch ? previous.passes + 1 : 1,
    result
  });
}

export function cachedVerifyPass(
  loopCtx: LoopTurnContext,
  toolCall: ProviderToolCall
): { record: VerifyPassRecord; htmlPath: string } | null {
  const call = verifyCallKey(toolCall);
  const record = call ? loopCtx.verifyPasses.get(call.key) : undefined;
  return call && record && record.writeEpoch === loopCtx.writeEpoch()
    ? { record, htmlPath: call.htmlPath }
    : null;
}

export function buildCachedVerifyRefusal(
  htmlPath: string,
  record: VerifyPassRecord
): PolicyRefusal {
  return {
    code: "verify_repeat_cached",
    answer: { fields: { path: htmlPath, passes: record.passes } },
    body:
      "This exact check already passed and nothing was written since — no new browser run. " +
      "Change code, or ask for different checks, to get a new result. If the task is met, report it and stop.\n\n" +
      `Last result: ${truncate(record.result, CACHED_RESULT_CHARS)}`
  };
}

export function verifyRepeatPreGuardStep(state: GuardExecutionState): void {
  const { loopCtx } = state.options;
  for (const toolCall of state.regularCalls) {
    const hit = cachedVerifyPass(loopCtx, toolCall);
    if (!hit) continue;
    const epoch = hit.record.writeEpoch;
    state.guard(toolCall, buildCachedVerifyRefusal(hit.htmlPath, hit.record), {
      guardId: "verify_repeat_cached",
      subject: hit.htmlPath,
      evidenceKey: `pass-${hit.record.passes}`,
      remedy: {
        description: "change code (or the checks) before verifying again",
        verifiable: () => loopCtx.writeEpoch() === epoch
      }
    });
  }
}
