/**
 * Imported conversations become Mokun chats through the one session store:
 * the transcript is saved like any chat's, the title, the source's own dates
 * and the `importedFrom` marker go beside it as metadata (never in the
 * transcript), and a "searchable" import is filed away afterwards.
 */
import { fileSession, saveSession, updateSessionRecord } from "../agent/session-store.js";
import type { AppSettings } from "../agent/theme-settings.js";
import type { ImportApp, ImportedConversation } from "./import-bundle.js";

export interface ChatWrite {
  conversation: ImportedConversation;
  /** Folder of the project the chat belongs to. */
  root: string;
  app: ImportApp;
  batchId: string;
  /** Position of the chat in its batch; makes the session id. */
  index: number;
  archived: boolean;
  settings: AppSettings;
}

/** Session ids are alphanumerics, dot, dash and underscore; a batch id already is. */
export function importedSessionId(batchId: string, index: number): string {
  return `${batchId}-c${index}`;
}

/** Save one conversation as a chat; false when the store refused it. */
export function writeImportedChat(write: ChatWrite): string | undefined {
  const { conversation, root, app, batchId, archived } = write;
  const id = importedSessionId(batchId, write.index);
  const floor = conversation.createdAt || Date.now();
  saveSession(
    id,
    {
      messages: conversation.messages.map((message) => ({
        role: message.role,
        text: message.text,
        createdAt: message.createdAt || floor
      }))
    },
    write.settings,
    root
  );
  const stamped = updateSessionRecord(id, (data) => {
    if (conversation.title) data.title = conversation.title;
    data.importedFrom = { app, batchId };
    if (conversation.createdAt) data.createdAt = conversation.createdAt;
    if (conversation.updatedAt) data.updatedAt = conversation.updatedAt;
    return true;
  });
  if (!stamped) return undefined;
  if (archived) fileSession(id, { archived: true });
  return id;
}
