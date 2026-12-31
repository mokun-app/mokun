/** The background-task panel's calls, answered by the runtime in front. */

import type { ChatStore } from "../application/chat-store.js";
import { readBackgroundTaskList } from "../domain/background-task.js";
import type { BackgroundTaskApi } from "../features/inspector/use-background-tasks.js";
import { uiText } from "../i18n/ui-text.js";
import { isRecord } from "../domain/is-record.js";

export function shellTaskApiFor(chatStore: Pick<ChatStore, "executeRaw">): BackgroundTaskApi {
  return {
    kill: async (taskId) => {
      const outcome = await chatStore.executeRaw("killInspectorShellTask", { taskId });
      const result = outcome.kind === "ok" ? outcome.result : null;
      if (!isRecord(result) || result.success !== true) {
        throw new Error(
          (isRecord(result) && typeof result.error === "string" && result.error) ||
            (outcome.kind === "ok" ? uiText("app.errors.kill") : outcome.message)
        );
      }
    },
    read: async (taskId) => {
      const params = { taskId, offset: 0, waitMs: 0 };
      const outcome = await chatStore.executeRaw("readInspectorShellTask", params);
      const result = outcome.kind === "ok" ? outcome.result : null;
      return isRecord(result) && typeof result.output === "string" ? result.output : null;
    },
    list: async () => {
      const outcome = await chatStore.executeRaw("listInspectorShellTasks", {});
      return readBackgroundTaskList(outcome.kind === "ok" ? outcome.result : null);
    }
  };
}
