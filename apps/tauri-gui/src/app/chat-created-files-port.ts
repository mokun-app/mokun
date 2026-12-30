/** The transcript's created-file cards: the session catalog and the Canvas / OS / save actions. */

import { readDesignPreviews } from "../domain/design-catalog.js";
import type { CreatedFilesPort } from "../features/chat/TurnCreatedFileCards.js";
import { saveArtifactExport } from "../infrastructure/tauri/design-bridge.js";
import {
  openDeliverable,
  openManagedPath,
  openPageInBrowser,
  saveManagedFileCopy
} from "../infrastructure/tauri/desktop-bridge.js";
import type { ChatPaneInput } from "./chat-pane-node.js";

/** Created-file cards (chat surface): the session catalog + Canvas / OS / save actions. */
export function createdFilesPort(input: ChatPaneInput): CreatedFilesPort | undefined {
  if (input.surface !== "chat") return undefined;
  const sessionId = input.view.focusedSessionId;
  return {
    artifacts: input.inspectorCommands.inspector.artifacts,
    roots: input.inspectorCommands.chatFileRoots,
    revealLabel: input.revealLabel,
    openInCanvas: input.openCanvas,
    openWithSystem: (diskPath) => openDeliverable(diskPath),
    openInBrowser: (diskPath, ref) => {
      const connectionId = input.view.stream.connectionId;
      return openPageInBrowser(
        diskPath,
        ref !== undefined && sessionId && connectionId
          ? { connectionId, sessionId, relativePath: ref }
          : undefined
      );
    },
    reveal: (diskPath) => openManagedPath(diskPath, true),
    download: (diskPath, displayName) => saveManagedFileCopy(diskPath, displayName),
    ...(sessionId ? { openInDesign: { port: input.openInDesign, sessionId } } : {}),
    ...(sessionId
      ? {
          share: {
            sessionId,
            connectionId: input.view.stream.connectionId ?? null,
            exportArtifact: saveArtifactExport,
            listUnits: async (id: string) => {
              const outcome = await input.chatStore.executeRaw("listChatArtifactPreviews", {
                sessionId: id
              });
              return outcome.kind === "ok" ? readDesignPreviews(outcome.result) : [];
            }
          }
        }
      : {})
  };
}
