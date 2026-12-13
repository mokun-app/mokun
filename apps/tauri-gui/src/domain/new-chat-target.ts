/**
 * Where a new chat starts. In the Chat tab's project tree a chat has no
 * project unless its own project row asked for one: every other entry point
 * (the top row, the shortcut, the palette, the empty state) names the shared
 * space, whatever chat or project is open. The runtime refuses an incognito
 * chat inside a project, so that one names nothing.
 */

/** The shared Mokun Chat space: the chats that belong to no project. */
export const SHARED_CHAT_PROJECT_ID = "default-chat";

export interface NewChatRequest {
  /** The Chat tab lists chats as a project tree (not Code, not the Design tab). */
  chatTree: boolean;
  incognito?: boolean | undefined;
  /** A project row's "New chat here". */
  chatProjectId?: string | undefined;
}

export type NewChatParams = { incognito: true } | { chatProjectId: string };

/** `createSession` params; undefined = the runtime's default (the open chat's folder). */
export function newChatParams(request: NewChatRequest): NewChatParams | undefined {
  if (request.incognito === true) return { incognito: true };
  if (request.chatProjectId) return { chatProjectId: request.chatProjectId };
  return request.chatTree ? { chatProjectId: SHARED_CHAT_PROJECT_ID } : undefined;
}
