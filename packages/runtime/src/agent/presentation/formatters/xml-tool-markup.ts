/**
 * Strip tool-call markup local models emit in text streams: every foreign family
 * `dialect/foreign-markup.ts` parses, plus ReAct `[tools]` / `action:` blocks
 * (same leak class). Used during streaming display and before persisting
 * assistant messages. Quoted code is left as written.
 */
import {
  hasForeignToolCallMarkup,
  stripForeignToolCallMarkup
} from "../../dialect/foreign-markup.js";
import { maskQuotedMarkup, outsideQuotes } from "../../dialect/quoted-markup.js";
import { stripChannelMarkupForDisplay } from "./channel-markup.js";
import {
  hasReactTextToolMarkup,
  stripReactTextToolMarkup
} from "../../dialect/react-text-tool-markup.js";

export function stripXmlToolCallMarkup(text: string): string {
  // Trimmed after the restore: an open fence ends the text inside a quoted span.
  return outsideQuotes(text, (own) =>
    stripReactTextToolMarkup(stripForeignToolCallMarkup(stripChannelMarkupForDisplay(own)))
  ).trim();
}

export function hasXmlToolCallMarkup(text: string): boolean {
  const own = maskQuotedMarkup(text).text;
  return (
    hasForeignToolCallMarkup(own) ||
    /<channel>\s*(?:thought|analysis|commentary|final)?/i.test(own) ||
    hasReactTextToolMarkup(own)
  );
}
