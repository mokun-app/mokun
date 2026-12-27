import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { AgentStore } from "../../agent/store/agent-store.js";
import type { AgentState } from "../../contracts/agent-state.js";
import { IPC_INTERACTION_METHODS, type IpcActionResult, type IpcMethod } from "../protocol.js";
import { sanitizeFileSelectAnswer } from "../../tools/user-input-request.js";
import { resolveUserInputStepAnswer } from "../../tools/user-input-answer.js";
import { completePermissionAsk } from "../../agent/permission/permission-ask-queue.js";
import { setSessionApprovalMode } from "../../agent/session/session-approval-mode.js";
import { ACCEPT_EDITS_MODE } from "../../permissions/approval-mode.js";
import {
  answerUserInputStep,
  completeUserInputAsk,
  stepBackUserInput,
  type UserInputStepThen
} from "../../agent/user-input-ask-queue.js";
import {
  inlineWidgetReplyAdmissionId,
  parseInlineWidgetReplyRequest,
  resolveInlineWidgetReply,
  withInlineWidgetChoice
} from "../../agent/inline-widget-reply.js";
import { admitSendOnce } from "./generation-send.js";

export interface InteractionProcessorContext {
  deps: IpcServerDeps;
}

/**
 * The store holding an ask: answers route by ask id to the conversation that
 * asked, focused or not (a background chat's question stays answerable).
 * Without a match (or an id) it is the action's own conversation.
 */
function storeHoldingAsk(
  deps: Pick<IpcServerDeps, "liveSessionStores" | "store">,
  holds: (state: AgentState) => boolean
): AgentStore {
  if (holds(deps.store.getState())) return deps.store;
  return deps.liveSessionStores?.().find((store) => holds(store.getState())) ?? deps.store;
}

/** `error` of a verdict that names an ask which is no longer the pending one. */
const STALE_ASK = "stale_ask";

/** The user's verdict on the pending permission ask, applied to the store that holds it. */
function resolvePermissionAction(
  deps: Pick<IpcServerDeps, "liveSessionStores" | "store">,
  params: unknown
): IpcActionResult {
  const { allowed, toolCallId, rememberPathPrefix, rememberRule, rememberMode } = params as {
    allowed: boolean;
    toolCallId?: string;
    rememberPathPrefix?: string;
    rememberRule?: string;
    rememberMode?: string;
  };
  // An allow names the ask the user saw: without the id it would approve
  // whichever ask is pending by now. A deny is the safe side and needs none.
  if (allowed === true && !toolCallId) {
    return {
      handled: true,
      result: { success: false, reason: "toolCallId required to allow" }
    };
  }
  const store = toolCallId
    ? storeHoldingAsk(deps, (state) => state.pendingPermission?.toolCallId === toolCallId)
    : deps.store;
  const state = store.getState();
  if (state.pendingPermission) {
    if (toolCallId && state.pendingPermission.toolCallId !== toolCallId) {
      return {
        handled: true,
        result: { success: false, reason: "stale permission", error: STALE_ASK }
      };
    }
    // "Allow, and remember this folder" — only meaningful together with an
    // allow, and only for the prefix the runtime itself offered.
    const remembered =
      allowed &&
      typeof rememberPathPrefix === "string" &&
      rememberPathPrefix === state.pendingPermission.rememberPathPrefix
        ? rememberPathPrefix
        : undefined;
    // Same contract for an offered settings rule (a browser host): a client
    // can confirm the runtime's offer, never name a rule of its own.
    const rememberedRule =
      allowed &&
      typeof rememberRule === "string" &&
      rememberRule === state.pendingPermission.rememberRule?.rule
        ? rememberRule
        : undefined;
    // Same contract for "allow edits in this chat": only the mode the ask offered,
    // and only for the chat that asked; nothing else about the answer widens.
    if (allowed && state.pendingPermission.modeOnly && rememberMode === ACCEPT_EDITS_MODE) {
      setSessionApprovalMode(store, ACCEPT_EDITS_MODE);
    }
    completePermissionAsk(
      store,
      remembered || rememberedRule
        ? {
            allowed: true,
            ...(remembered ? { rememberPathPrefix: remembered } : {}),
            ...(rememberedRule ? { rememberRule: rememberedRule } : {})
          }
        : allowed
    );
    return { handled: true, result: { success: true } };
  }
  return {
    handled: true,
    result: {
      success: false,
      reason: "no pending permission",
      // The ask the client names is gone (answered, or its run ended).
      ...(toolCallId ? { error: STALE_ASK } : {})
    }
  };
}

/** An answer to a question that is no longer the one on screen; `named` marks it like a permission's. */
function staleUserInput(named: boolean): IpcActionResult {
  return {
    handled: true,
    result: { success: false, reason: "stale user input", ...(named ? { error: STALE_ASK } : {}) }
  };
}

/** The user's answer to the visible question, applied to the store that holds it. */
function resolveUserInputAction(
  deps: Pick<IpcServerDeps, "liveSessionStores" | "store" | "workspaceRoot">,
  params: unknown
): IpcActionResult {
  const { id, answer, optionId, optionIds, customText, cancelled, back, then, stepIndex } =
    params as {
      id?: string;
      answer?: string;
      optionId?: string;
      optionIds?: string[];
      customText?: string;
      cancelled?: boolean;
      back?: boolean;
      then?: string;
      stepIndex?: number;
    };
  const store =
    typeof id === "string" && id
      ? storeHoldingAsk(deps, (state) => state.pendingUserInput?.id === id)
      : deps.store;
  const pending = store.getState().pendingUserInput;
  // The id names the question the user actually answered; older clients
  // omit it and address whatever is visible (backward compatible).
  if (typeof id === "string" && id && pending?.id !== id) {
    return staleUserInput(stepIndex !== undefined);
  }
  // One id covers every step: a client that names its step is not applied to another.
  if (stepIndex !== undefined && pending?.stepIndex !== stepIndex) return staleUserInput(true);
  if (!pending) {
    return { handled: true, result: { success: true } };
  }
  if (cancelled) {
    completeUserInputAsk(store, pending.id, null);
    return { handled: true, result: { success: true } };
  }
  if (back) {
    stepBackUserInput(store, pending);
    return { handled: true, result: { success: true } };
  }

  const step = pending.steps[pending.stepIndex] ?? pending.steps[0];
  let resolvedAnswer = typeof answer === "string" ? answer : "";
  if (step?.kind === "fileSelect") {
    const sanitized = sanitizeFileSelectAnswer(resolvedAnswer, deps.workspaceRoot);
    if (!sanitized.ok) {
      return { handled: true, result: { success: false, reason: sanitized.reason } };
    }
    resolvedAnswer = sanitized.answer;
  }
  const resolved = resolveUserInputStepAnswer(step ?? { options: [] }, {
    answer: resolvedAnswer,
    optionId,
    optionIds,
    customText
  });
  if (!resolved.ok) {
    return { handled: true, result: { success: false, reason: resolved.reason } };
  }
  const move: UserInputStepThen | undefined =
    then === "next" || then === "submit" ? then : undefined;
  if (!answerUserInputStep(store, pending, resolved.value, move)) {
    return { handled: true, result: { success: false, reason: "a question is still unanswered" } };
  }
  return { handled: true, result: { success: true } };
}

export async function handleInteractionAction(
  context: InteractionProcessorContext,
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  if (!IPC_INTERACTION_METHODS.has(method as IpcMethod)) return { handled: false };
  const { deps } = context;

  switch (method) {
    case "resolvePermission":
      return resolvePermissionAction(deps, params);

    case "resolveUserInput":
      return resolveUserInputAction(deps, params);

    case "chooseInlineWidgetReply": {
      const request = parseInlineWidgetReplyRequest(params);
      if ("error" in request) {
        return { handled: true, result: { success: false, reason: request.error } };
      }
      const resolved = resolveInlineWidgetReply(deps.store.getState().messages, request);
      if (!resolved.ok)
        return { handled: true, result: { success: false, reason: resolved.error } };
      const sent = await admitSendOnce(
        deps,
        { text: resolved.text, clientMessageId: inlineWidgetReplyAdmissionId(request) },
        undefined
      );
      if (!sent.success) {
        return { handled: true, result: { success: false, reason: sent.reason ?? "not sent" } };
      }
      deps.store.setState((state) => withInlineWidgetChoice(state, request));
      return { handled: true, result: { success: true, queued: sent.queued === true } };
    }
  }

  return { handled: false };
}
