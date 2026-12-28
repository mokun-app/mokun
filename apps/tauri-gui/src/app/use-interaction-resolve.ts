/**
 * HITL verdict dispatch: permission allow/deny/always and user-input
 * submit/cancel. Prompts themselves arrive via the store view; this hook owns
 * the busy and error treatment of the resolve round-trips. Decisions stay
 * runtime-owned. "Always" follows Swift `ChatInputView`: persist the rule
 * through the existing allow-list commands, then allow once; a failed
 * persist denies (safe direction) and surfaces the error. A path prompt
 * remembers its folder through `resolvePermission.rememberPathPrefix`,
 * which the runtime honours only for the prefix it offered itself.
 */

import { useCallback, useState } from "react";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import type { PermissionAlwaysOptionView } from "../application/permission-always-option.js";
import {
  userInputParams,
  type UserInputMove,
  type UserInputSubmission
} from "../application/user-input-submission.js";
import type { SettingsExtrasCommands } from "./use-settings-extras-commands.js";
import { uiText } from "../i18n/ui-text.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";

export type AllowListCommands = Pick<
  SettingsExtrasCommands,
  "addAllowedCommands" | "allowMcpTools"
>;

export interface InteractionResolve {
  busy: boolean;
  error: string | null;
  resolvePermission: (allowed: boolean) => void;
  /** Remember the runtime-offered scope (the first when no id), then allow. No-op when none is offered. */
  resolvePermissionAlways: (optionId?: string) => void;
  /** An answer; `move` in a walked questionnaire (next step, or send them all). */
  submitUserInput: (submission: UserInputSubmission, move?: UserInputMove) => void;
  /** The previous step of a walked questionnaire, its answer kept. */
  stepBackUserInput: () => void;
  cancelUserInput: () => void;
}

/** Saves the choice; a failure is an answer too, because the call is then refused. */
async function persistAlways(
  allowList: AllowListCommands,
  choice: PermissionAlwaysOptionView,
  toolCallId: string
): Promise<{ success: boolean; reason?: string }> {
  try {
    return choice.kind === "mcpTool"
      ? await allowList.allowMcpTools(choice.values)
      : await allowList.addAllowedCommands(choice.values, { scope: choice.scope, toolCallId });
  } catch (cause) {
    return { success: false, reason: unknownErrorMessage(cause, "") };
  }
}

export function useInteractionResolve(
  chatStore: ChatStore,
  view: ShellChatView,
  allowList: AllowListCommands
): InteractionResolve {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resolveWith = useCallback(
    async (method: string, params: Record<string, unknown>, failure: string): Promise<boolean> => {
      setBusy(true);
      setError(null);
      try {
        const ok = (await chatStore.command(method, params)).kind === "done";
        if (!ok) setError(failure);
        return ok;
      } finally {
        setBusy(false);
      }
    },
    [chatStore]
  );

  return {
    busy,
    error,
    resolvePermission: (allowed: boolean) => {
      const prompt = view.pendingPermission;
      if (!prompt) return;
      void resolveWith(
        "resolvePermission",
        { allowed, toolCallId: prompt.toolCallId },
        allowed
          ? uiText("interactions.errors.allow", { tool: prompt.toolName })
          : uiText("interactions.errors.deny", { tool: prompt.toolName })
      );
    },
    resolvePermissionAlways: (optionId?: string) => {
      const prompt = view.pendingPermission;
      const options = prompt?.presentation.alwaysOptions ?? [];
      const choice = options.find((option) => option.id === optionId) ?? options[0];
      if (!prompt || !choice) return;
      const toolCallId = prompt.toolCallId;
      if (choice.kind === "path" || choice.kind === "rule" || choice.kind === "mode") {
        void resolveWith(
          "resolvePermission",
          {
            allowed: true,
            toolCallId,
            ...(choice.kind === "path"
              ? { rememberPathPrefix: choice.value }
              : choice.kind === "rule"
                ? { rememberRule: choice.value }
                : { rememberMode: choice.value })
          },
          uiText("interactions.errors.allow", { tool: prompt.toolName })
        );
        return;
      }
      void (async () => {
        setBusy(true);
        setError(null);
        const persisted = await persistAlways(allowList, choice, toolCallId);
        setBusy(false);
        if (!persisted.success) {
          await resolveWith("resolvePermission", { allowed: false, toolCallId }, "");
          setError(
            persisted.reason
              ? uiText("interactions.errors.permissionUpdateReason", { reason: persisted.reason })
              : uiText("interactions.errors.permissionUpdate")
          );
          return;
        }
        await resolveWith(
          "resolvePermission",
          { allowed: true, toolCallId },
          uiText("interactions.errors.allow", { tool: prompt.toolName })
        );
      })();
    },
    // `id` names the question the user saw; the runtime rejects a stale id
    // instead of answering whichever question is visible by then.
    submitUserInput: (submission: UserInputSubmission, move?: UserInputMove) => {
      const prompt = view.pendingUserInput;
      if (!prompt) return;
      void resolveWith(
        "resolveUserInput",
        userInputParams(prompt.id, submission, move),
        uiText("interactions.errors.sendAnswer")
      );
    },
    stepBackUserInput: () => {
      const prompt = view.pendingUserInput;
      if (!prompt) return;
      void resolveWith(
        "resolveUserInput",
        { id: prompt.id, back: true },
        uiText("interactions.errors.sendAnswer")
      );
    },
    cancelUserInput: () => {
      const prompt = view.pendingUserInput;
      if (!prompt) return;
      void resolveWith(
        "resolveUserInput",
        { id: prompt.id, cancelled: true },
        uiText("interactions.errors.cancel")
      );
    }
  };
}
