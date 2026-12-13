/**
 * The last lines of the streamed page source as the generating stage's code
 * panel shows them, and a tiny tokenizer that tints them (markup tags and
 * attributes, strings, punctuation). The runtime sends only the end of the
 * source, so the number of the last line is estimated from how much of it has
 * been streamed unless the caller keeps count (`design-generating-source-flow.ts`).
 * One line at a time and nothing guessed about the language, so a
 * half-streamed line still tints. Mirrors Mac `DesignGeneratingSourceLines.swift`
 * and `DesignGeneratingSourceTokens.swift`.
 */

export interface SourceLine {
  /** Text plus how often that text came before in the window: stable while the window slides. */
  id: string;
  number: number;
  text: string;
  /** Where the line starts in the tail, in characters. */
  startOffset: number;
}

/** Characters of a source line shown; longer lines are cut. Mirrors Mac. @provenance cap */
export const MAX_LINE_LENGTH = 160;

export function visibleLines(
  tail: string,
  chars: number,
  limit: number,
  lastNumber: number | null = null
): SourceLine[] {
  if (limit <= 0 || tail.length === 0) return [];
  let lines = tail.split("\n");
  const offsets: number[] = [];
  let cursor = 0;
  for (const line of lines) {
    offsets.push(cursor);
    cursor += line.length + 1;
  }
  const isWholeSource = chars <= tail.length;
  if (!isWholeSource && lines.length > 1) {
    lines = lines.slice(1);
    offsets.shift();
  }
  const average = Math.max(1, tail.length / Math.max(1, lines.length));
  const last =
    lastNumber ??
    (isWholeSource ? lines.length : Math.max(lines.length, Math.round(chars / average)));
  const firstNumber = last - lines.length + 1;
  const seen = new Map<string, number>();
  const all = lines.map((raw, position): SourceLine => {
    const text = raw.replaceAll("\t", "  ").slice(0, MAX_LINE_LENGTH);
    const count = (seen.get(text) ?? 0) + 1;
    seen.set(text, count);
    return {
      id: `${text}#${count}`,
      number: firstNumber + position,
      text,
      startOffset: offsets[position]!
    };
  });
  return all.slice(-limit);
}

export type TokenKind = "text" | "tag" | "attribute" | "string" | "punctuation";

export interface SourceToken {
  kind: TokenKind;
  text: string;
}

const PUNCTUATION = "{}()[];:,=<>/.#@&|+*!?";
const isWordCharacter = (char: string): boolean => /[\p{L}\p{N}_-]/u.test(char);

export function tokenize(line: string): SourceToken[] {
  const chars = Array.from(line);
  const selectorEnd = chars.includes("<") ? 0 : Math.max(0, chars.indexOf("{"));
  const tokens: SourceToken[] = [];
  const add = (kind: TokenKind, text: string): void => {
    const last = tokens[tokens.length - 1];
    if (last && last.kind === "text" && kind === "text") last.text += text;
    else tokens.push({ kind, text });
  };
  let index = 0;
  let inTag = false;
  let expectName = false;
  while (index < chars.length) {
    const char = chars[index]!;
    const next = chars[index + 1];
    if (char === '"' || char === "'") {
      let end = index + 1;
      while (end < chars.length && chars[end] !== char) end += 1;
      end = Math.min(end + 1, chars.length);
      add("string", chars.slice(index, end).join(""));
      index = end;
    } else if (char === "<") {
      const opener = next === "/" || next === "!" ? 2 : 1;
      add("punctuation", chars.slice(index, index + opener).join(""));
      index += opener;
      inTag = true;
      expectName = true;
    } else if (inTag && char === "/" && next === ">") {
      add("punctuation", "/>");
      index += 2;
      inTag = false;
    } else if (inTag && char === ">") {
      add("punctuation", ">");
      index += 1;
      inTag = false;
    } else if (isWordCharacter(char)) {
      let end = index;
      while (end < chars.length && isWordCharacter(chars[end]!)) end += 1;
      let following = end;
      while (following < chars.length && chars[following] === " ") following += 1;
      const follower = chars[following];
      const kind: TokenKind =
        inTag && expectName
          ? "tag"
          : follower === "=" || follower === ":"
            ? "attribute"
            : index < selectorEnd
              ? "tag"
              : "text";
      add(kind, chars.slice(index, end).join(""));
      expectName = false;
      index = end;
    } else if (PUNCTUATION.includes(char)) {
      add("punctuation", char);
      index += 1;
    } else {
      add("text", char);
      index += 1;
    }
  }
  return tokens;
}

/** The first `count` characters of a tokenized line. */
export function truncateTokens(tokens: readonly SourceToken[], count: number): SourceToken[] {
  let remaining = count;
  const result: SourceToken[] = [];
  for (const token of tokens) {
    if (remaining <= 0) break;
    const text = token.text.length <= remaining ? token.text : token.text.slice(0, remaining);
    result.push({ kind: token.kind, text });
    remaining -= text.length;
  }
  return result;
}
