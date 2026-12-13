/**
 * The runtime calls of the delete-chat sheet: which files the chat owns and moving one into the
 * project. The app provides the port; without one a chat is deleted after the plain confirmation.
 */

import { createContext, useContext } from "react";
import type { ChatDeleteFile } from "./chat-delete-files-model.js";

export interface ChatDeleteFilesPort {
  /** The chat's files; null when the runtime could not list them. */
  list: (sessionId: string) => Promise<ChatDeleteFile[] | null>;
  /** Keeps the file in the project; resolves to the runtime's refusal, null on success. */
  keep: (sessionId: string, ref: string) => Promise<string | null>;
}

const ChatDeleteFilesContext = createContext<ChatDeleteFilesPort | null>(null);

export const ChatDeleteFilesProvider = ChatDeleteFilesContext.Provider;

export function useChatDeleteFilesPort(): ChatDeleteFilesPort | null {
  return useContext(ChatDeleteFilesContext);
}
