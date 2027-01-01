/**
 * Each chat's unsent composer text, kept outside the composer view: a surface
 * that replaces the chat (the design overview) unmounts the composer, and the
 * drafts of every chat have to be there when it returns. A returned message the
 * runtime may hold already is remembered beside its draft until the user edits,
 * sends or dismisses it, or the chat shows it. In memory only.
 */

const drafts = new Map<string, string>();

type HandedBack = (sessionId: string | null, text: string) => void;
const listeners = new Set<HandedBack>();

/** A returned message the runtime may hold already, as it came back into the field. */
export interface UnconfirmedDraft {
  field: string;
  /** The message as it was sent: only a message of the chat that reads so is this one. */
  sent: string;
  typedBefore: string;
  /** The files that came back with it. */
  attachmentIds: readonly string[];
  dismissed: boolean;
}

const unconfirmed = new Map<string, UnconfirmedDraft>();
const unconfirmedListeners = new Set<() => void>();
let unconfirmedRevision = 0;

function unconfirmedChanged(): void {
  unconfirmedRevision += 1;
  for (const listener of [...unconfirmedListeners]) listener();
}

export function subscribeUnconfirmed(listener: () => void): () => void {
  unconfirmedListeners.add(listener);
  return () => unconfirmedListeners.delete(listener);
}

export function unconfirmedSnapshot(): number {
  return unconfirmedRevision;
}

export function unconfirmedDraft(sessionId: string | null): UnconfirmedDraft | null {
  return sessionId === null ? null : (unconfirmed.get(sessionId) ?? null);
}

export function dismissUnconfirmed(sessionId: string | null): void {
  const entry = unconfirmedDraft(sessionId);
  if (!entry || sessionId === null) return;
  unconfirmed.set(sessionId, { ...entry, dismissed: true });
  unconfirmedChanged();
}

/** The user sends: what they do with the returned message is decided. */
export function forgetUnconfirmed(sessionId: string | null): void {
  if (sessionId !== null && unconfirmed.delete(sessionId)) unconfirmedChanged();
}

export function composerDraftOf(sessionId: string | null): string {
  return sessionId === null ? "" : (drafts.get(sessionId) ?? "");
}

export function keepComposerDraft(sessionId: string | null, text: string): void {
  if (sessionId === null) return;
  if (text === "") drafts.delete(sessionId);
  else drafts.set(sessionId, text);
}

/**
 * Puts a text nothing sent, and no screen kept, into its chat's draft, after
 * anything already there. A mounted composer hears of it through `onDraftHandedBack`.
 */
export function handBackDraft(sessionId: string | null, text: string): void {
  const kept = composerDraftOf(sessionId);
  const next = kept && kept !== text ? `${kept}\n${text}` : text;
  putDraft(sessionId, next);
}

/** Lets a handed-back text go again, when its chat's draft is still exactly that. */
export function takeBackDraft(sessionId: string | null, text: string): void {
  if (composerDraftOf(sessionId) === text) putDraft(sessionId, "");
}

function putDraft(sessionId: string | null, text: string): void {
  keepComposerDraft(sessionId, text);
  for (const listener of listeners) listener(sessionId, text);
}

/** `handBackDraft` for a send that got no answer: the draft says it may have arrived. */
export function handBackUnconfirmed(
  sessionId: string,
  text: string,
  attachmentIds: readonly string[]
): void {
  const typedBefore = composerDraftOf(sessionId);
  handBackDraft(sessionId, text);
  unconfirmed.set(sessionId, {
    field: composerDraftOf(sessionId),
    sent: text,
    typedBefore,
    attachmentIds,
    dismissed: false
  });
  unconfirmedChanged();
}

/**
 * Whether the chat shows the returned message among its transcript rows. Rows carry no client
 * message id, so the text decides (`textDeferred`: the row holds only the start of a long one). A
 * message sent from elsewhere while this one never arrived leaves the draft alone.
 */
export function showsUnconfirmed(
  sessionId: string,
  messages: readonly Record<string, unknown>[]
): boolean {
  const sent = unconfirmed.get(sessionId)?.sent.trim();
  if (sent === undefined) return false;
  return messages.some((message) => {
    if (message.role !== "user" || message.audience === "control") return false;
    if (typeof message.text !== "string") return false;
    const text = message.text.trim();
    return message.textDeferred === true ? sent.startsWith(text) : text === sent;
  });
}

/**
 * The chat shows the message: the returned draft leaves the composer (a text changed since
 * stays). Answers the files that went with the message; their chips leave without detaching.
 */
export function confirmArrival(sessionId: string): readonly string[] {
  const entry = unconfirmed.get(sessionId);
  if (!entry) return [];
  unconfirmed.delete(sessionId);
  if (composerDraftOf(sessionId) === entry.field) putDraft(sessionId, entry.typedBefore);
  unconfirmedChanged();
  return entry.attachmentIds;
}

export function onDraftHandedBack(listener: HandedBack): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** A send that succeeded retires its text, also when the composer that sent it is gone. */
export function dropSentDraft(sessionId: string | null, sent: string): void {
  if (sessionId !== null && drafts.get(sessionId) === sent) drafts.delete(sessionId);
}

/** Test isolation: forgets every draft. */
export function clearComposerDrafts(): void {
  drafts.clear();
  unconfirmed.clear();
  unconfirmedChanged();
}
