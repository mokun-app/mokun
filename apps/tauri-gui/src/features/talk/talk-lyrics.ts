/**
 * How the talk screen reads the answer: split into the answer's own paragraphs, with the stretch
 * being spoken, what was said before it and what is still to come. Offsets are UTF-16, as the
 * runtime counts them (`talk-caption.ts`). Swift twin: `TalkTurnPolicy` (Captions).
 */

export interface TalkParagraph {
  id: number;
  /** Where the paragraph sits in the whole answer. */
  start: number;
  end: number;
  text: string;
}

export interface TalkSpan {
  start: number;
  end: number;
}

const SPACE = /\s/u;

function isSpace(text: string, index: number): boolean {
  return SPACE.test(text.charAt(index));
}

/** The answer split only at its own line breaks; blank stretches vanish. */
export function talkParagraphs(text: string): TalkParagraph[] {
  const result: TalkParagraph[] = [];
  let start = 0;
  const close = (end: number): void => {
    let from = start;
    let to = end;
    while (from < to && isSpace(text, from)) from += 1;
    while (to > from && isSpace(text, to - 1)) to -= 1;
    if (to > from)
      result.push({ id: result.length, start: from, end: to, text: text.slice(from, to) });
    start = end + 1;
  };
  for (let index = 0; index < text.length; index += 1) {
    const unit = text.charCodeAt(index);
    if (unit === 0x0a || unit === 0x0d) close(index);
  }
  close(text.length);
  return result;
}

/** `offset` moved forward to the end of the word it falls in, so a cut never splits a word. */
export function talkWordEnd(text: string, offset: number): number {
  let cut = Math.min(Math.max(0, offset), text.length);
  if (cut === 0 || cut >= text.length || isSpace(text, cut - 1)) return cut;
  while (cut < text.length && !isSpace(text, cut)) cut += 1;
  return cut;
}

/**
 * The stretch being spoken: from the end of the last fully heard chunk to the end of the first
 * one the heard mark has not passed (text no chunk covers yet counts as the last chunk). Both
 * ends sit on word ends. Null once everything is heard.
 */
export function talkCurrentSpan(
  text: string,
  boundaries: readonly number[],
  heardEnd: number
): TalkSpan | null {
  const ends = [
    ...[...boundaries].sort((a, b) => a - b).filter((end) => end > 0 && end < text.length),
    text.length
  ];
  const index = ends.findIndex((end) => end > heardEnd);
  if (index < 0) return null;
  const start = index === 0 ? 0 : talkWordEnd(text, ends[index - 1] ?? 0);
  const end = talkWordEnd(text, ends[index] ?? text.length);
  return start < end ? { start, end } : null;
}

/** The paragraph cut into what lies before `from`, up to `to`, and after (absolute offsets). */
export function splitTalkParagraph(
  paragraph: TalkParagraph,
  from: number,
  to: number
): { before: string; within: string; after: string } {
  const length = paragraph.text.length;
  const low = Math.min(Math.max(from - paragraph.start, 0), length);
  const high = Math.min(Math.max(to - paragraph.start, low), length);
  return {
    before: paragraph.text.slice(0, low),
    within: paragraph.text.slice(low, high),
    after: paragraph.text.slice(high)
  };
}

/** The paragraph a span starting at `offset` begins in. */
export function paragraphContaining(
  paragraphs: readonly TalkParagraph[],
  offset: number
): number | null {
  return paragraphs.find((paragraph) => paragraph.end > offset)?.id ?? null;
}

function isDenseScript(codePoint: number): boolean {
  return (
    (codePoint >= 0x3040 && codePoint <= 0x30ff) ||
    (codePoint >= 0x3400 && codePoint <= 0x4dbf) ||
    (codePoint >= 0x4e00 && codePoint <= 0x9fff) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7af) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff)
  );
}

/** Characters weighed by script: a CJK character carries about three Latin ones. */
export function latinEquivalentLength(text: string): number {
  let total = 0;
  for (const char of text) {
    if (SPACE.test(char)) continue;
    total += isDenseScript(char.codePointAt(0) ?? 0) ? 3 : 1;
  }
  return total;
}
