/**
 * Whose working folder the displayed chat has: its own choice or its project's
 * (`workingFolderStatus.origin`). Read when the chat or its folder changes; null until the runtime
 * answers and while the chat has no folder.
 */

import { useEffect, useState } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { isRecord } from "../domain/is-record.js";

export type WorkingFolderOrigin = "chat" | "project";

export function readWorkingFolderOrigin(result: unknown): WorkingFolderOrigin | null {
  if (!isRecord(result) || result.success !== true || typeof result.root !== "string") return null;
  return result.origin === "project" || result.origin === "chat" ? result.origin : null;
}

export function useWorkingFolderOrigin(
  chatStore: ChatStore,
  sessionId: string | null,
  folderPath: string | null | undefined
): WorkingFolderOrigin | null {
  const [answer, setAnswer] = useState<{
    scope: string;
    origin: WorkingFolderOrigin | null;
  } | null>(null);
  const scope = `${sessionId ?? ""}\u0000${folderPath ?? ""}`;
  useEffect(() => {
    if (!folderPath) return;
    let cancelled = false;
    void chatStore
      .executeRaw("workingFolderStatus", {})
      .then((outcome) => {
        if (!cancelled) {
          setAnswer({
            scope,
            origin: outcome.kind === "ok" ? readWorkingFolderOrigin(outcome.result) : null
          });
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [chatStore, scope, folderPath]);
  return folderPath && answer?.scope === scope ? answer.origin : null;
}
