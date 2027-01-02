/** The user's stop of one sub-agent of the shown chat; the answer that started it goes on. */

import type { ChatStore } from "../application/chat-store.js";
import { showToast } from "../application/toast-store.js";
import { isRecord } from "../domain/is-record.js";
import { uiText } from "../i18n/ui-text.js";

export async function stopSubAgent(
  chatStore: Pick<ChatStore, "executeRaw" | "getSnapshot">,
  agentId: string
): Promise<boolean> {
  const { focusedSessionId: id } = chatStore.getSnapshot();
  const outcome = id ? await chatStore.executeRaw("stopSubAgent", { id, agentId }) : null;
  const result = outcome?.kind === "ok" ? outcome.result : null;
  if (isRecord(result) && result.success === true) return true;
  showToast(uiText("chat.subAgent.stopFailed"), { isError: true });
  return false;
}
