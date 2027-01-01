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

/** What the person goes on with where a chat goes back to one of their messages: its text. */
export interface ForkDraft {
  draft?: string;
  /** Files of that message, which do not come along. */
  filesLeftOut?: number;
}

const countOf = (list: unknown): number => (Array.isArray(list) ? list.length : 0);

/** A user message as something to change and send again. */
export function messageDraft(message: ForkableMessage): ForkDraft {
  // The runtime's own words are nothing to go on writing from.
  if (message.pullRequestNews) return {};
  const sender = message.fromSession as { body?: string } | undefined;
  const draft = sender?.body ?? (typeof message.text === "string" ? message.text : "");
  const filesLeftOut = countOf(message.attachmentPaths) + countOf(message.documentAttachments);
  return { ...(draft.trim() ? { draft } : {}), ...(filesLeftOut ? { filesLeftOut } : {}) };
}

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
  return { messages: messages.slice(0, index), ...messageDraft(at) };
}

/**
 * What the model of the fork has to know about the files, which are not part of the copy:
 * the conversation ends earlier than the work on disk, or the work lies in another folder.
 * Undefined where both agree.
 */
export function forkFilesNote(
  source: readonly ForkableMessage[],
  kept: number,
  fromWorktree: boolean
): string | undefined {
  if (fromWorktree) {
    return "[Mokun] This chat is a copy of another one that works in its own git worktree. What was changed there is not in this folder. Read a file here before you describe or change it.";
  }
  if (!source.slice(kept).some((message) => message.role === "assistant")) return undefined;
  return "[Mokun] This chat is a copy that begins at an earlier point of another one. That chat went on after this point and works in the same folder, so files and commits can hold later work that is not in this conversation. Read the files and the git log as they are now before you describe, compare or change that work.";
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
