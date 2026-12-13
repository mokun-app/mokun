/**
 * A chat's preview line as plain text: the runtime keeps the start of the answer as written, so
 * markdown marks (list dashes, emphasis, headings, links, code) are taken out before a row shows it.
 */

const RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/```[^\n]*\n?/g, " "],
  [/!\[([^\]]*)\]\([^)]*\)/g, "$1"],
  [/\[([^\]]+)\]\([^)]*\)/g, "$1"],
  [/^\s{0,3}(?:#{1,6}|>+)\s+/gm, ""],
  [/^\s*(?:[-*+]|\d+[.)])\s+/gm, ""],
  [/(\*\*|__)(.+?)\1/g, "$2"],
  [/\*(?=\S)(.+?)(?<=\S)\*/g, "$1"],
  [/(?<!\w)_(?=\S)(.+?)(?<=\S)_(?!\w)/g, "$1"],
  [/~~(.+?)~~/g, "$1"],
  [/`([^`]*)`/g, "$1"]
];

export function plainPreview(markdown: string): string {
  let text = markdown;
  for (const [pattern, replacement] of RULES) text = text.replace(pattern, replacement);
  return text.replace(/\s+/g, " ").trim();
}

const isWordChar = (char: string): boolean => /[\p{L}\p{N}]/u.test(char);
const isUnspaced = (char: string): boolean =>
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(char);

const lettersOf = (value: string): string[] =>
  Array.from(value.normalize("NFKC").toLowerCase()).filter(isWordChar);

/**
 * How many UTF-16 units at the start of `text` only repeat `title` (and the separators after it), 0
 * when the text does not begin with the title. Letters and digits are compared case-folded and
 * punctuation or spacing between them is ignored, so the match needs no word list; the title must
 * end on a word boundary (an unspaced script counts every character as one).
 */
export function titleEchoLength(text: string, title: string): number {
  const wanted = lettersOf(title);
  if (wanted.length === 0) return 0;
  let matched = 0;
  let at = 0;
  let last = "";
  while (at < text.length && matched < wanted.length) {
    const char = String.fromCodePoint(text.codePointAt(at) ?? 0);
    at += char.length;
    for (const letter of lettersOf(char)) {
      if (matched >= wanted.length || letter !== wanted[matched]) return 0;
      matched += 1;
      last = char;
    }
  }
  if (matched < wanted.length) return 0;
  const next = at < text.length ? String.fromCodePoint(text.codePointAt(at) ?? 0) : "";
  if (next !== "" && isWordChar(next) && !(isUnspaced(next) && isUnspaced(last))) return 0;
  while (at < text.length) {
    const char = String.fromCodePoint(text.codePointAt(at) ?? 0);
    if (isWordChar(char)) break;
    at += char.length;
  }
  return at;
}

/** A preview line without its leading repeat of the chat title ("Harbor timetable Here is…"). */
export function withoutTitleEcho(text: string, title: string): string {
  return text.slice(titleEchoLength(text, title));
}
