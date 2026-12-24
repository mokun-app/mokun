/**
 * After a barge-in the stored transcript must say what the user heard: the
 * answer is cut at the end of the last chunk the client played, and answers
 * after it (never heard) lose their text. Pure over the message list.
 */

import type { StoreMessage } from "../../agent/store/agent-store-types.js";
import type { SegmentRecord } from "./talk-segment-feed.js";

export interface PlayedMark {
  segment: number;
  /** UTF-16 end offset of the last chunk played, in its segment's text. */
  end: number;
}

export type HeardCut =
  | { kind: "none" }
  | { kind: "untouched"; messageId: string }
  | { kind: "cut"; messages: StoreMessage[]; messageId: string; original: string; kept: string };

/** The stored assistant message a streamed segment became: the same words, whole or a prefix. */
function messageOfSegment(
  messages: readonly StoreMessage[],
  segment: SegmentRecord
): StoreMessage | undefined {
  const streamed = segment.text.trim();
  if (streamed === "") return undefined;
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index] as StoreMessage;
    if (message.role !== "assistant") continue;
    const stored = message.text.trim();
    if (stored === "") continue;
    if (stored.startsWith(streamed) || streamed.startsWith(stored)) return message;
  }
  return undefined;
}

export function cutTranscriptToHeard(
  messages: readonly StoreMessage[],
  segments: readonly SegmentRecord[],
  played: PlayedMark | null
): HeardCut {
  const last = segments.at(-1);
  if (!played) {
    const unheard = last ? messageOfSegment(messages, last) : undefined;
    return unheard ? { kind: "untouched", messageId: unheard.id } : { kind: "none" };
  }
  const heardSegment = segments.find((segment) => segment.index === played.segment);
  const heard = heardSegment ? messageOfSegment(messages, heardSegment) : undefined;
  if (!heard) return { kind: "none" };
  const position = messages.indexOf(heard);
  const kept = heard.text.slice(0, played.end).trimEnd();
  const next: StoreMessage[] = [];
  messages.forEach((message, index) => {
    if (index === position) next.push({ ...message, text: kept });
    else if (index < position || message.role !== "assistant") next.push(message);
    else if (message.toolCalls?.length) next.push({ ...message, text: "" });
  });
  return { kind: "cut", messages: next, messageId: heard.id, original: heard.text, kept };
}
