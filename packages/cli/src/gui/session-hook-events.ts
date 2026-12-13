// User hook events a conversation's lifecycle raises outside the agent loop:
// `Notification` when the chat starts waiting on the user (a permission prompt
// or a question), `SessionEnd` when the chat is deleted or the app quits.
// Both are observational and never block the GUI.

import type { SessionScope } from "./session-scope.js";
import { unknownErrorMessage } from "@mokun/runtime";

type HookScope = Pick<SessionScope, "store" | "hookRunner" | "sessionId">;

function fire(
  scope: HookScope,
  event: "Notification" | "SessionEnd",
  input: Record<string, unknown>
): void {
  const runner = scope.hookRunner;
  if (!runner) return;
  void runner
    .run(event, { session_id: scope.sessionId, ...input })
    .catch((error: unknown) =>
      console.warn(`[hooks] ${event} hook failed: ${unknownErrorMessage(error)}`)
    );
}

/** Raise `Notification` once per new permission prompt / question on this chat. */
export function watchWaitingOnUser(scope: HookScope): () => void {
  if (!scope.hookRunner) return () => undefined;
  let permissionId = scope.store.getState().pendingPermission?.toolCallId;
  let inputId = scope.store.getState().pendingUserInput?.id;
  return scope.store.subscribe((state) => {
    const permission = state.pendingPermission;
    if (permission && permission.toolCallId !== permissionId) {
      fire(scope, "Notification", {
        matcher: "permission_prompt",
        notification_type: "permission_prompt",
        message: `Mokun needs your permission to use ${permission.toolName}`,
        tool_name: permission.toolName
      });
    }
    permissionId = permission?.toolCallId;
    const input = state.pendingUserInput;
    if (input && input.id !== inputId) {
      fire(scope, "Notification", {
        matcher: "input_request",
        notification_type: "input_request",
        message: input.steps[input.stepIndex]?.question ?? "Mokun is waiting for your input"
      });
    }
    inputId = input?.id;
  });
}

export type SessionEndReason = "deleted" | "shutdown";

/**
 * Whether a dispose ends the conversation. An idle chat leaving memory does
 * not (it can reopen); a deleted one or the runtime shutting down does.
 */
export function sessionEndReasonOf(options: {
  save: boolean;
  reason?: SessionEndReason;
}): SessionEndReason | undefined {
  return options.reason ?? (options.save ? undefined : "deleted");
}

export function raiseSessionEnd(scope: HookScope, reason: SessionEndReason): void {
  fire(scope, "SessionEnd", { matcher: reason, reason });
}
