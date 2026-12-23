/**
 * Each chat's unsent composer text, kept outside the composer view: a surface
 * that replaces the chat (the design overview) unmounts the composer, and the
 * drafts of every chat have to be there when it returns. In memory only.
 */

const drafts = new Map<string, string>();

export function composerDraftOf(sessionId: string | null): string {
  return sessionId === null ? "" : (drafts.get(sessionId) ?? "");
}

export function keepComposerDraft(sessionId: string | null, text: string): void {
  if (sessionId === null) return;
  if (text === "") drafts.delete(sessionId);
  else drafts.set(sessionId, text);
}

/** A send that succeeded retires its text, also when the composer that sent it is gone. */
export function dropSentDraft(sessionId: string | null, sent: string): void {
  if (sessionId !== null && drafts.get(sessionId) === sent) drafts.delete(sessionId);
}

/** Test isolation: forgets every draft. */
export function clearComposerDrafts(): void {
  drafts.clear();
}
