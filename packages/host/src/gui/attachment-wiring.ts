/**
 * Composition root for the runtime AttachmentRegistry: which project a chat
 * session's uploads belong to (`chats/<sessionId>/uploads/` of it) and the
 * pending → `state.attachments` projection every client renders. Admission
 * logic lives in the runtime.
 */

import {
  AttachmentRegistry,
  createAttachmentStoreLayout,
  isToolScreenshotPath,
  toStoreAttachment,
  type MediaService
} from "@mokun/runtime";

import { chatProjectRootOfSession } from "./session-worktree-wiring.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";

type AttachmentWiringContext = Pick<
  GuiRuntimeContext,
  "workspaceRoot" | "isChatMode" | "sessionHost" | "unsavedSessions"
> & { mediaService: MediaService };

/**
 * The tool lane's image ingest: a screenshot from the pruned screenshot folder
 * is first kept as a durable copy of the chat, so the vision marker and the
 * step that shows it carry the durable path.
 */
export function attachToolImage(
  ctx: Pick<GuiRuntimeContext, "attachments" | "mediaService">,
  sessionId: string,
  sourcePath: string
): ReturnType<MediaService["attachImageFromPath"]> {
  const retained = isToolScreenshotPath(sourcePath)
    ? ctx.attachments.retainToolImage(sessionId, sourcePath)
    : Promise.resolve(sourcePath);
  return retained.then((stored) => ctx.mediaService.attachImageFromPath(sessionId, stored));
}

export function createAttachmentRegistry(ctx: AttachmentWiringContext): AttachmentRegistry {
  const registry = new AttachmentRegistry({
    layout: createAttachmentStoreLayout({
      workspaceRoot: ctx.workspaceRoot,
      isChatMode: ctx.isChatMode,
      // A pending upload belongs to a live chat (its own project); any other
      // id is a re-admission of an earlier chat — of the project it belongs to.
      resolveChatProjectRoot: (sessionId) => chatProjectRootOfSession(ctx, sessionId)
    }),
    ingestImage: (sessionId, storedPath) =>
      ctx.mediaService.attachImageFromPath(sessionId, storedPath, "user"),
    releaseImage: (imageId) => ctx.mediaService.detachImageById(imageId)
  });
  // Every live chat shows its own staged chips.
  registry.onChange(() => {
    for (const scope of ctx.sessionHost.liveScopes()) {
      const pending = registry.pending(scope.sessionId).map(toStoreAttachment);
      scope.store.setState((prev) => ({ ...prev, attachments: pending }));
    }
  });
  return registry;
}
