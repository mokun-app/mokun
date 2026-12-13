/**
 * Strip tool-call markup local models emit in text streams: every foreign family
 * `dialect/foreign-markup.ts` parses, plus ReAct `[tools]` / `action:` blocks
 * (same leak class). Used during streaming display and before persisting
 * assistant messages.
 */
import { hasForeignToolCallMarkup, stripForeignToolCallMarkup } from "../dialect/foreign-markup.js";
import { stripChannelMarkupForDisplay } from "./channel-markup.js";
import { hasReactTextToolMarkup, stripReactTextToolMarkup } from "./react-text-tool-markup.js";

export function stripXmlToolCallMarkup(text: string): string {
  const result = stripForeignToolCallMarkup(stripChannelMarkupForDisplay(text));
  return stripReactTextToolMarkup(result).trim();
}

export function hasXmlToolCallMarkup(text: string): boolean {
  return (
    hasForeignToolCallMarkup(text) ||
    /<channel>\s*(?:thought|analysis|commentary|final)?/i.test(text) ||
    hasReactTextToolMarkup(text)
  );
}
