/**
 * A passing workspace_browser_verify of a static page is answered from the
 * evidence ledger while nothing was written since: the same check on the same
 * bytes cannot say anything new. A write anywhere in the workspace (tool, shell
 * effect, sub-agent — the file ledger's generations) moves the epoch and
 * retires the pass count, so edit → verify cycles never read as a loop.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { modelCheckCall, repeatedModelPass } from "../evidence/verification-evidence.js";
import type { LoopTurnContext } from "./loop-turn/loop-turn-context.js";
import type { GuardExecutionState } from "./tool-call/tool-call-pre-guards-types.js";
import type { PolicyRefusal } from "../policy/steering-render.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";

/** The page of a repeated static-page verify and its earlier passes; null for a URL target (server state is not tracked). */
export function cachedVerifyPass(
  loopCtx: Pick<LoopTurnContext, "evidenceLedger" | "files">,
  toolCall: ProviderToolCall
): { passes: number; summary: string; htmlPath: string } | null {
  const { name, arguments: argumentsJson = "" } = toolCall.function;
  if (name !== "workspace_browser_verify") return null;
  const args = parseNormalizedToolArguments(argumentsJson, { toolName: name });
  const htmlPath = typeof args.html_path === "string" ? args.html_path.trim() : "";
  if (!htmlPath) return null;
  const earlier = repeatedModelPass(
    loopCtx.evidenceLedger,
    name,
    modelCheckCall(name, argumentsJson, loopCtx.files.writeEpoch())
  );
  return earlier ? { ...earlier, htmlPath } : null;
}

export function buildCachedVerifyRefusal(
  htmlPath: string,
  earlier: { passes: number; summary: string }
): PolicyRefusal {
  return {
    code: "verify_repeat_cached",
    answer: { fields: { path: htmlPath, passes: earlier.passes } },
    body:
      "This exact check already passed and nothing was written since — no new browser run. " +
      "Change code, or ask for different checks, to get a new result. If the task is met, report it and stop.\n\n" +
      `Last result: ${earlier.summary}`
  };
}

export function verifyRepeatPreGuardStep(state: GuardExecutionState): void {
  const { loopCtx } = state.options;
  for (const toolCall of state.regularCalls) {
    const hit = cachedVerifyPass(loopCtx, toolCall);
    if (!hit) continue;
    const epoch = loopCtx.files.writeEpoch();
    state.guard(toolCall, buildCachedVerifyRefusal(hit.htmlPath, hit), {
      guardId: "verify_repeat_cached",
      subject: hit.htmlPath,
      remedy: {
        description: "change code (or the checks) before verifying again",
        verifiable: () => loopCtx.files.writeEpoch() === epoch
      }
    });
  }
}
