/**
 * IPC adapter for the ChatGPT-plan sign-in: each command maps an `executeRaw`
 * envelope to a validated `ChatgptPlanStatus` or throws the runtime's message.
 */

import type { RuntimePort } from "../application/project-port.js";
import {
  readChatgptPlanStatus,
  readChatgptSignOutResult,
  type ChatgptPlanActions,
  type ChatgptPlanStatus
} from "../features/providers/chatgpt-plan.js";
import { openExternalUrl } from "../infrastructure/tauri/desktop-bridge.js";
import { uiText } from "../i18n/ui-text.js";

export function chatgptPlanActionsFor(chatStore: RuntimePort): ChatgptPlanActions {
  const run = async (
    method: string,
    read: (value: unknown) => ChatgptPlanStatus | null,
    params?: unknown
  ): Promise<ChatgptPlanStatus> => {
    const outcome = await chatStore.executeRaw(method, params);
    if (outcome.kind !== "ok") throw new Error(outcome.message);
    const status = read(outcome.result);
    if (!status) throw new Error(uiText("providers.chatgpt.statusFailed"));
    return status;
  };
  return {
    status: () => run("getChatgptPlanStatus", readChatgptPlanStatus),
    signIn: (params) => run("startChatgptPlanSignIn", readChatgptPlanStatus, params),
    cancel: () => run("cancelChatgptPlanSignIn", readChatgptPlanStatus),
    signOut: () => run("signOutChatgptPlan", readChatgptSignOutResult),
    openUrl: (url) => {
      void openExternalUrl(url).catch(() => undefined);
    }
  };
}
