/**
 * Where durable attachment copies live.
 *
 * - Chat mode: the chat session's own `chats/<sessionId>/uploads/` — the
 *   session folder is the chat's workspace, and deleting the chat deletes it.
 * - Code mode: the harness-owned, gitignored `.mokun/attachments/<sessionId>/`.
 *
 * Files already inside the workspace are referenced in place in both modes: an
 * attached repo file is a reference to that file (edits land on the real
 * file), not a snapshot the model could silently diverge from.
 */

import path from "node:path";

import { CHAT_UPLOADS_DIR, chatSessionRoot } from "../workspace/chat-session-layout.js";
import type { AttachmentStoreLayout } from "./attachment-durable-store.js";

export const CODE_ATTACHMENT_DIR = path.join(".mokun", "attachments");

export function createAttachmentStoreLayout(options: {
  workspaceRoot: string;
  isChatMode: boolean;
  /** Chat mode: the project a session belongs to (defaults to `workspaceRoot`). */
  resolveChatProjectRoot?: (sessionId: string) => string;
}): AttachmentStoreLayout {
  const root = path.resolve(options.workspaceRoot);
  return {
    resolveDirectory(sessionId: string): string {
      if (options.isChatMode) {
        const projectRoot = options.resolveChatProjectRoot?.(sessionId) ?? root;
        return path.join(chatSessionRoot(projectRoot, sessionId), CHAT_UPLOADS_DIR);
      }
      return path.join(root, CODE_ATTACHMENT_DIR, sessionId.replace(/[^A-Za-z0-9_-]/g, "_"));
    },
    managedRoots(): string[] {
      return [root];
    }
  };
}
