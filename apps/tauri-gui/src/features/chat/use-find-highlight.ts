/**
 * Marks the find bar's words in the transcript's messages (Swift `TranscriptFindHighlight`). The CSS
 * Custom Highlight API paints ranges without touching the DOM React owns; an engine without it shows
 * the found message only.
 */

import { useEffect, type RefObject } from "react";
import { findRanges } from "../../domain/transcript-find.js";

/** The `::highlight()` name in `globals.css`. */
const HIGHLIGHT = "transcript-find";
const MESSAGES = '[id^="message-"]';

function messageRanges(root: HTMLElement, needle: string): Range[] {
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const found = findRanges(node.nodeValue ?? "", needle);
    if (found.length === 0 || !node.parentElement?.closest(MESSAGES)) continue;
    for (const [start, end] of found) {
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, end);
      ranges.push(range);
    }
  }
  return ranges;
}

export function useFindHighlight(root: RefObject<HTMLElement | null>, query: string): void {
  const needle = query.trim();
  useEffect(() => {
    const element = root.current;
    if (!element || needle === "" || typeof Highlight === "undefined" || !CSS.highlights) return;
    const paint = (): void => {
      CSS.highlights.set(HIGHLIGHT, new Highlight(...messageRanges(element, needle)));
    };
    paint();
    // A streamed answer, an expanded step or older messages bring new text.
    let frame = 0;
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(paint);
    });
    observer.observe(element, { childList: true, characterData: true, subtree: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      CSS.highlights.delete(HIGHLIGHT);
    };
  }, [root, needle]);
}
