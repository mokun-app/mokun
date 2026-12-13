/**
 * After verify fixation / loop cap, block more workspace_browser_verify until
 * the model reads the page script source — extends verify_thrash RecoveryMode.
 */

import path from "node:path";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { normalizeRelPath } from "../../tools/workspace-scan-utils.js";
import { toWorkspaceRelativePath } from "../../tools/workspace-path-resolve.js";
import {
  peekVerifyFailAttemptCount,
  VERIFY_FAIL_ATTEMPT_CAP
} from "../../tools/workspace-browser-verify.js";
import type { GuardMeta } from "../policy/pre-guard-policy.js";
import { refusalFromMode, type RecoveryModeState } from "./recovery-mode.js";
import type { PolicyRefusal } from "../steering-render.js";
import { buildVerifyThrashRecoveryMode } from "../behavioral-bug-policy.js";
import type { LoopTurnContext } from "./loop-turn-context.js";
import type { GuardExecutionState } from "./tool-call-pre-guards-types.js";
import { type HarnessMessageChannel } from "./harness-message-channel.js";
import { parseNormalizedToolArguments } from "../../tools/tool-arg-normalize.js";

export function parseBrowserVerifyHtmlPath(toolCall: ProviderToolCall): string | null {
  if (toolCall.function.name !== "workspace_browser_verify") return null;
  const args = parseNormalizedToolArguments(toolCall.function.arguments ?? "", {
    toolName: toolCall.function.name
  });
  return typeof args.html_path === "string" && args.html_path.trim() ? args.html_path.trim() : null;
}

/**
 * Both sides go through the one workspace path resolver, so `./index.html`, an
 * absolute path under the workspace, and `index.html` name the same subject — a
 * read of any spelling satisfies the remedy for any other spelling. An
 * asymmetric match turned the sticky block into a remedy no read could satisfy.
 */
function workspaceSubjectKey(rawPath: string, workspaceRoot: string): string {
  return path.posix.normalize(normalizeRelPath(toWorkspaceRelativePath(rawPath, workspaceRoot)));
}

function subjectReadSatisfied(
  loopCtx: LoopTurnContext,
  htmlPath: string,
  workspaceRoot: string
): boolean {
  const subject = workspaceSubjectKey(htmlPath, workspaceRoot);
  for (const read of loopCtx.filesReadThisSession) {
    if (workspaceSubjectKey(read, workspaceRoot) === subject) return true;
  }
  return false;
}

export function buildVerifyThrashRefusal(htmlPath: string): PolicyRefusal {
  return refusalFromMode(buildVerifyThrashRecoveryMode({ htmlPath }));
}

export function shouldBlockBrowserVerifyForThrash(options: {
  loopCtx: LoopTurnContext;
  workspaceRoot: string;
  htmlPath: string | null;
}): { block: boolean; refusal?: PolicyRefusal; htmlPath?: string; failAttempts?: number } {
  const { loopCtx, workspaceRoot, htmlPath } = options;
  if (!htmlPath) return { block: false };

  const failAttempts = peekVerifyFailAttemptCount(workspaceRoot, htmlPath);
  // The read-first variant of `buildVerifyThrashRecoveryMode` prescribes
  // `repair_current_file`; the ladder-satisfied variant prescribes
  // `finish_with_done` and must not block. Key on the owner's contract, not
  // on an action string no builder of this kind emits.
  const thrashRecovery =
    loopCtx.activeRecoveryMode?.kind === "verify_thrash" &&
    loopCtx.activeRecoveryMode.requiredNextAction !== "finish_with_done";
  const atCap = failAttempts >= VERIFY_FAIL_ATTEMPT_CAP;

  if (!thrashRecovery && !atCap) return { block: false };
  if (subjectReadSatisfied(loopCtx, htmlPath, workspaceRoot)) return { block: false };

  return {
    block: true,
    htmlPath,
    failAttempts,
    refusal: buildVerifyThrashRefusal(htmlPath)
  };
}

export function applyVerifyThrashPreGuard(input: {
  regularCalls: ProviderToolCall[];
  loopCtx: LoopTurnContext;
  workspaceRoot: string;
  guard: (toolCall: ProviderToolCall, refusal: PolicyRefusal, meta: GuardMeta) => boolean;
  addSystemMessage: (message: string, channel: HarnessMessageChannel) => void;
  addStructuredControl: (
    key: string,
    state: import("./phases/types.js").RunControlState,
    options?: import("./run-controls.js").RunControlOptions
  ) => void;
}): { regularCalls: ProviderToolCall[] } {
  const verifyCalls = input.regularCalls.filter(
    (tc) => tc.function.name === "workspace_browser_verify"
  );
  if (verifyCalls.length === 0) {
    return { regularCalls: input.regularCalls };
  }

  let mode: RecoveryModeState | null =
    input.loopCtx.activeRecoveryMode?.kind === "verify_thrash"
      ? input.loopCtx.activeRecoveryMode
      : null;

  const blocked: ProviderToolCall[] = [];
  for (const tc of verifyCalls) {
    const htmlPath = parseBrowserVerifyHtmlPath(tc);
    const decision = shouldBlockBrowserVerifyForThrash({
      loopCtx: input.loopCtx,
      workspaceRoot: input.workspaceRoot,
      htmlPath
    });
    if (!decision.block || !decision.refusal) continue;
    if (
      input.guard(tc, decision.refusal, {
        guardId: "verify_thrash_read_first",
        subject: htmlPath ?? "browser-verify",
        evidenceKey: "unread-script",
        remedy: {
          description: `workspace_read on ${htmlPath ?? "html_path"} before another verify`,
          verifiable: () =>
            htmlPath ? !subjectReadSatisfied(input.loopCtx, htmlPath, input.workspaceRoot) : false
        }
      })
    ) {
      blocked.push(tc);
      if (!mode && htmlPath) {
        mode = buildVerifyThrashRecoveryMode({ htmlPath });
        input.loopCtx.armRecoveryMode(mode);
      }
    }
  }

  if (blocked.length === 0) {
    return { regularCalls: input.regularCalls };
  }

  const blockedIds = new Set(blocked.map((tc) => tc.id));
  const regularCalls = input.regularCalls.filter((tc) => !blockedIds.has(tc.id));
  if (mode) {
    input.addStructuredControl("verify-thrash", { kind: "recovery-mode", mode });
  }
  return { regularCalls };
}

export function verifyThrashPreGuardStep(state: GuardExecutionState): void {
  const { loopCtx, workspaceRoot, sink } = state.options;
  const result = applyVerifyThrashPreGuard({
    regularCalls: state.regularCalls,
    loopCtx,
    workspaceRoot,
    guard: state.guard,
    addSystemMessage: (message, channel) => sink.addSystemMessage(message, channel),
    addStructuredControl: (key, control, options) =>
      sink.addStructuredControl(key, control, options)
  });
  state.regularCalls = result.regularCalls;
}
