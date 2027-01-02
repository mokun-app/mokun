/**
 * Composer draft highlighting — `@file` and `#file` references render tinted so they read
 * as structure, not prose. Pure tokenizer; the rule mirrors the trigger it
 * decorates (`activeFileMention` in `file-mention.ts`). A leading `/command`
 * stays plain: its chip above the field shows it once. A path with whitespace
 * is the quoted form `@"my folder/a b.md"`.
 * Cross-client table: `contracts/composer-highlight.json` (Swift
 * `ComposerTokenHighlight`). Offsets are UTF-16 code units.
 */

export type ComposerHighlightKind = "file";

export interface ComposerHighlightToken {
  kind: ComposerHighlightKind;
  start: number;
  length: number;
}

export interface ComposerHighlightSegment {
  text: string;
  kind: ComposerHighlightKind | null;
}

const WHITESPACE = /\s/;

function isWhitespace(ch: string | undefined): boolean {
  return ch !== undefined && WHITESPACE.test(ch);
}

/**
 * End (exclusive) of the quoted reference `@"…"` whose sign sits at `sign`: one
 * or more characters other than `"` and a newline, then the closing quote.
 * Null without a closing quote on that line.
 */
function quotedEnd(text: string, sign: number): number | null {
  if (text[sign + 1] !== '"') return null;
  let end = sign + 2;
  while (end < text.length && text[end] !== '"' && text[end] !== "\n") end += 1;
  return end > sign + 2 && text[end] === '"' ? end + 1 : null;
}

/** End (exclusive) of the non-whitespace run starting at `from`. */
function runEnd(text: string, from: number): number {
  let end = from;
  while (end < text.length && !isWhitespace(text[end])) end += 1;
  return end;
}

export function composerHighlightTokens(text: string): ComposerHighlightToken[] {
  const tokens: ComposerHighlightToken[] = [];
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== "#" && text[index] !== "@") continue;
    if (index > 0 && !isWhitespace(text[index - 1])) continue;
    const end = quotedEnd(text, index) ?? runEnd(text, index + 1);
    if (end > index + 1) tokens.push({ kind: "file", start: index, length: end - index });
    index = end - 1;
  }
  return tokens;
}

/** Splits the draft into plain and tinted runs for the editor backdrop. */
export function composerHighlightSegments(
  text: string,
  tokens: readonly ComposerHighlightToken[]
): ComposerHighlightSegment[] {
  const segments: ComposerHighlightSegment[] = [];
  let cursor = 0;
  for (const token of tokens) {
    if (token.start > cursor) segments.push({ text: text.slice(cursor, token.start), kind: null });
    segments.push({ text: text.slice(token.start, token.start + token.length), kind: token.kind });
    cursor = token.start + token.length;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), kind: null });
  return segments;
}
