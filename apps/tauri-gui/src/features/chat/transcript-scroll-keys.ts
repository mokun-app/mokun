/**
 * Scrolling the transcript from the message field. Page keys always mean the transcript: a message is
 * never pages long. Home and End do while there is no text to move through.
 */

import type { KeyboardEvent } from "react";
import { bottomScrollTop } from "./chat-scroll-anchor.js";

/** Part of the view a page step keeps, so the reader finds the line again. @provenance design */
const PAGE_OVERLAP = 0.1;

function targetTop(key: string, transcript: HTMLElement, fieldIsEmpty: boolean): number | null {
  const page = transcript.clientHeight * (1 - PAGE_OVERLAP);
  if (key === "PageUp") return transcript.scrollTop - page;
  if (key === "PageDown") return transcript.scrollTop + page;
  if (fieldIsEmpty && key === "Home") return 0;
  if (fieldIsEmpty && key === "End") return bottomScrollTop(transcript);
  return null;
}

/** True when the key was one of these and the chat shows a transcript. */
export function scrollTranscriptWith(event: KeyboardEvent<HTMLTextAreaElement>): boolean {
  if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false;
  const transcript = event.currentTarget
    .closest("section")
    ?.querySelector<HTMLElement>("[data-timeline-stage] [data-transcript]");
  if (!transcript) return false;
  const top = targetTop(event.key, transcript, event.currentTarget.value === "");
  if (top === null) return false;
  event.preventDefault();
  transcript.scrollTop = top;
  return true;
}
