/**
 * What a listener should hear of assistant Markdown: code blocks, tables,
 * images, HTML and URLs are skipped, links keep their text, headings, emphasis
 * and list markers become plain words. The projection of the Markdown owner
 * (`utils/markdown-plain-text.ts`) with `speakable: true`; the chat transcript
 * keeps the full message.
 */

import {
  createMarkdownLineProjector,
  markdownToPlainText,
  type MarkdownLineProjector
} from "../utils/markdown-plain-text.js";

/** Line projector for streaming: an unclosed code fence skips everything until it closes. */
export function createSpeakableLineProjector(): MarkdownLineProjector {
  return createMarkdownLineProjector({ speakable: true });
}

/** Speakable words of a whole message or of a streaming prefix of one. */
export function speakableText(markdown: string): string {
  return markdownToPlainText(markdown, { speakable: true })
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}
