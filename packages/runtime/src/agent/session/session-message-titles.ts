// What a chat is called in a message between sessions.
import type { SessionMeta } from "../../sessions/session-list-store.js";
import {
  resolvePersistedSessionTitle,
  sessionTitleIsDerived
} from "../../sessions/session-title.js";
import { truncate } from "../../utils/text-utils.js";
import { UNTITLED_SESSION } from "../presentation/session-message-result.js";

export function titleOf(
  meta: SessionMeta | undefined,
  messages: ReadonlyArray<{ role?: string; text?: string }>
): string {
  const title =
    meta?.title?.trim() ||
    resolvePersistedSessionTitle({
      messages: messages.map(({ role, text }) => ({ role: role ?? "", text: text ?? "" }))
    });
  return truncate(title?.replace(/\s+/g, " ") ?? "", 80, "") || UNTITLED_SESSION;
}

/**
 * The title the user or the model gave a conversation — what a receiver may
 * read as its name. A title that is only the first prompt cut short is user
 * text (often an imperative), so it is no name: the envelope carries the id.
 */
export function ownTitleOf(
  meta: SessionMeta | undefined,
  messages: ReadonlyArray<{ role?: string; text?: string }>
): string | undefined {
  const title = meta?.title?.trim();
  if (!title) return undefined;
  const turns = messages.map(({ role, text }) => ({ role: role ?? "", text: text ?? "" }));
  if (sessionTitleIsDerived(title, turns)) return undefined;
  return truncate(title.replace(/\s+/g, " "), 80, "") || undefined;
}
