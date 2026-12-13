/**
 * `reorderChatProjects` with the order shown at once: the new order is
 * applied to the list, put back when the runtime refuses, and the listing is
 * read again either way so the rows carry the stored order.
 */

import { useCallback, type Dispatch, type SetStateAction } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { withProjectOrder } from "../application/project-order.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import { isRecord } from "../domain/is-record.js";

export function useReorderProjects(input: {
  chatStore: ChatStore;
  projects: ChatProjectSummary[];
  setProjects: Dispatch<SetStateAction<ChatProjectSummary[]>>;
  refreshProjects: () => Promise<void>;
}): (ids: string[]) => Promise<void> {
  const { chatStore, projects, setProjects, refreshProjects } = input;
  return useCallback(
    async (ids: string[]): Promise<void> => {
      const before = projects;
      setProjects(withProjectOrder(before, ids));
      try {
        const outcome = await chatStore.executeRaw("reorderChatProjects", { ids });
        if (outcome.kind !== "ok") throw new Error(outcome.message);
        const result = outcome.result;
        if (isRecord(result) && result.success === false) {
          throw new Error(typeof result.error === "string" ? result.error : "reorderChatProjects");
        }
      } catch (error) {
        setProjects(before);
        throw error;
      } finally {
        await refreshProjects();
      }
    },
    [chatStore, projects, setProjects, refreshProjects]
  );
}
