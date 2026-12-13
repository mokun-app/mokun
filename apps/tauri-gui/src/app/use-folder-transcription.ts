/**
 * The working-folder chip's transcription port: the runtime's plan and the
 * opt-in (`getFolderTranscriptionPlan` / `setFolderTranscription`).
 */

import { useMemo } from "react";

import type { ChatStore } from "../application/chat-store.js";
import {
  readFolderTranscriptionPlan,
  type FolderTranscriptionPort
} from "../domain/folder-transcription.js";

export function useFolderTranscription(chatStore: ChatStore): FolderTranscriptionPort {
  return useMemo(
    () => ({
      load: async () => {
        const outcome = await chatStore.executeRaw("getFolderTranscriptionPlan", {});
        return outcome.kind === "ok" ? readFolderTranscriptionPlan(outcome.result) : null;
      },
      setEnabled: async (enabled: boolean) => {
        const outcome = await chatStore.executeRaw("setFolderTranscription", { enabled });
        return (
          outcome.kind === "ok" &&
          (outcome.result as { success?: unknown } | null)?.success === true
        );
      }
    }),
    [chatStore]
  );
}
