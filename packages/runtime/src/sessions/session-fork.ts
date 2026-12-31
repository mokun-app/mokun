/**
 * Where a fork of a chat begins. From an answer it holds everything through that answer;
 * from a user message everything before it, and the message's text to change and send —
 * a copied question nobody answered would be a dead end.
 */
import { sessionTitleIsDerived } from "./session-title.js";

interface ForkableMessage {
  id?: unknown;
  role?: unknown;
  text?: unknown;
  fromSession?: unknown;
  pullRequestNews?: unknown;
  attachmentPaths?: unknown;
  documentAttachments?: unknown;
}

/** What the person goes on with in the fork: the text of the message it begins at. */
export interface ForkDraft {
  draft?: string;
  /** Files of that message, which stay with the source chat. */
  filesLeftOut?: number;
}

const countOf = (list: unknown): number => (Array.isArray(list) ? list.length : 0);

export function forkedMessages<T extends ForkableMessage>(
  messages: readonly T[],
  messageId: string
): { messages: T[] } & ForkDraft {
  const index = messages.findIndex((message) => message.id === messageId);
  const at = messages[index];
  if (at?.role === "assistant") {
    // An answer's tool rows stand behind it.
    let end = index + 1;
    while (messages[end]?.role === "tool") end += 1;
    return { messages: messages.slice(0, end) };
  }
  if (at?.role !== "user") throw new Error("Unable to find the message to fork from");
  // The runtime's own words are nothing to go on writing from.
  if (at.pullRequestNews) return { messages: messages.slice(0, index) };
  const sender = at.fromSession as { body?: string } | undefined;
  const draft = sender?.body ?? (typeof at.text === "string" ? at.text : "");
  const filesLeftOut = countOf(at.attachmentPaths) + countOf(at.documentAttachments);
  return {
    messages: messages.slice(0, index),
    ...(draft.trim() ? { draft } : {}),
    ...(filesLeftOut ? { filesLeftOut } : {})
  };
}

const COPY_NUMBER_RE = / \((\d+)\)$/;

/**
 * The fork's own title, `Seed order (2)`: the source's name with the next number `taken` leaves
 * free. Undefined while the source still goes by its first line, which a model title replaces.
 */
export function forkTitle(
  source: { title?: string; messages: Array<{ role: string; text?: string }> },
  taken: Iterable<string | undefined>
): string | undefined {
  const title = source.title?.trim();
  if (!title || sessionTitleIsDerived(title, source.messages)) return undefined;
  const name = title.replace(COPY_NUMBER_RE, "");
  const used = new Set(taken);
  let copy = 2;
  while (used.has(`${name} (${copy})`)) copy += 1;
  return `${name} (${copy})`;
}
