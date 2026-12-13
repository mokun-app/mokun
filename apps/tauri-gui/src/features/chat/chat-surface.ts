/**
 * The surface (Chat or Code tab) the transcript belongs to. Rows that exist
 * only in the Code tab (the files-changed review card) read it; Swift reads
 * `appState.surfaceMode` at the same places.
 */

import { createContext, useContext } from "react";

export type ChatSurface = "chat" | "code";

export const ChatSurfaceContext = createContext<ChatSurface>("code");

export function useChatSurface(): ChatSurface {
  return useContext(ChatSurfaceContext);
}
