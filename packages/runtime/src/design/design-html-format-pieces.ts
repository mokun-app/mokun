import { latinEquivalentLength } from "../utils/text-segmentation.js";
import { scanStartTag, type StartTagAttribute } from "../utils/html-tag-scan.js";

/**
 * The line layout of the HTML formatter (`design-html-format.ts`) and the
 * break points inside one start tag. Output is a stream of pieces: text that
 * stays together, a soft break where whitespace is not significant (the
 * separator when the line fits, a newline and an indent when it does not), and
 * a hard break between structural lines.
 */

/**
 * Longest formatted line, in Latin-character equivalents: a model reads a
 * file through a tool that clips long lines, and a snippet or icon it has to
 * copy must arrive whole.
 * @provenance design
 */
export const FORMAT_LINE_BOUND = 200;

export type Piece =
  | { kind: "text"; text: string }
  | { kind: "soft"; sep: string; indent: number }
  | { kind: "hard"; indent: number };

export const text = (value: string): Piece => ({ kind: "text", text: value });
export const hard = (indent: number): Piece => ({ kind: "hard", indent });
const soft = (sep: string, indent: number): Piece => ({ kind: "soft", sep, indent });

const indentOf = (levels: number): string => "  ".repeat(Math.max(0, levels));

/** The pieces as lines: a word (the text between soft breaks) moves to a new line only when it would pass the bound. */
export function layoutPieces(pieces: readonly Piece[], bound = FORMAT_LINE_BOUND): string {
  const lines: string[] = [];
  let line = "";
  let width = 0;
  let fresh = true;
  let word = "";
  let gap: { sep: string; indent: number } | null = null;
  const place = (): void => {
    if (word === "") return;
    const wordWidth = latinEquivalentLength(word);
    if (fresh || gap === null) {
      line += word;
      width += wordWidth;
    } else if (width + latinEquivalentLength(gap.sep) + wordWidth > bound) {
      lines.push(line);
      line = indentOf(gap.indent) + word;
      width = latinEquivalentLength(line);
    } else {
      line += gap.sep + word;
      width += latinEquivalentLength(gap.sep) + wordWidth;
    }
    fresh = false;
    gap = null;
    word = "";
  };
  for (const piece of pieces) {
    if (piece.kind === "text") {
      word += piece.text;
    } else if (piece.kind === "soft") {
      if (word === "" && gap !== null) gap = { sep: gap.sep + piece.sep, indent: piece.indent };
      else {
        place();
        gap = { sep: piece.sep, indent: piece.indent };
      }
    } else {
      place();
      gap = null;
      if (!fresh) lines.push(line.trimEnd());
      line = indentOf(piece.indent);
      width = latinEquivalentLength(line);
      fresh = true;
    }
  }
  place();
  if (!fresh) lines.push(line.trimEnd());
  return lines.join("\n");
}

/** Scripts a line break between two words reads as the space it replaces. */
const SPACED_SCRIPT = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{N}\p{P}\p{S}]/u;
const INTERIOR_SPACE = /(?<=\S)[ \t\r\n]+(?=\S)/g;

/** Text content: where whitespace collapses, a space between two words of a spaced script may become a line break. */
export function textPieces(content: string, collapsible: boolean, indent: number): Piece[] {
  if (!collapsible) return [text(content)];
  const out: Piece[] = [];
  let from = 0;
  for (const space of content.matchAll(INTERIOR_SPACE)) {
    const end = space.index + space[0].length;
    const before = [...content.slice(Math.max(0, space.index - 2), space.index)].at(-1) ?? "";
    const after = [...content.slice(end, end + 2)][0] ?? "";
    if (!SPACED_SCRIPT.test(before) || !SPACED_SCRIPT.test(after)) continue;
    out.push(text(content.slice(from, space.index)), soft(" ", indent));
    from = end;
  }
  out.push(text(content.slice(from)));
  return out;
}

const ENTITY = /^&(?:#\d+|#x[\da-f]+|[a-z][\da-z]*);/i;

/**
 * An inline `style` value with breaks after a declaration and after a comma
 * inside a function. Strings, `url(...)`, escapes and entities stay whole.
 */
function styleValuePieces(value: string, indent: number): Piece[] {
  const out: Piece[] = [];
  let chunk = "";
  let quote = "";
  let depth = 0;
  let urlDepth = 0;
  for (let i = 0; i < value.length; i += 1) {
    const char = value[i]!;
    const entity = char === "&" ? ENTITY.exec(value.slice(i, i + 12))?.[0] : undefined;
    if (char === "\\" || entity) {
      const token = entity ?? value.slice(i, i + 2);
      chunk += token;
      i += token.length - 1;
    } else if (quote) {
      chunk += char;
      if (char === quote) quote = "";
    } else if (char === "'" || char === '"') {
      quote = char;
      chunk += char;
    } else {
      if (char === "(") {
        depth += 1;
        if (urlDepth === 0 && /url$/i.test(value.slice(Math.max(0, i - 3), i))) urlDepth = depth;
      } else if (char === ")") {
        if (urlDepth === depth) urlDepth = 0;
        depth = Math.max(0, depth - 1);
      }
      chunk += char;
      const breaks = (char === ";" && depth === 0) || (char === "," && depth > 0 && urlDepth === 0);
      if (breaks) {
        const space = /^\s/.test(value.slice(i + 1, i + 2));
        while (/^\s/.test(value.slice(i + 1, i + 2))) i += 1;
        out.push(text(chunk), soft(space ? " " : "", indent));
        chunk = "";
      }
    }
  }
  out.push(text(chunk));
  return out;
}

const PATH_DATA = /^[\sMmLlHhVvCcSsQqTtAaZz\d.,+eE-]+$/;
const PATH_COMMAND = /(?=[MmLlHhVvCcSsQqTtAaZz])/;

/**
 * Path data with every command on its own break point (a space before each
 * command letter, so the data reads the same wherever it breaks) and
 * long argument lists breakable at their spaces.
 */
function pathDataPieces(value: string, indent: number): Piece[] {
  if (!PATH_DATA.test(value)) return [text(value)];
  const out: Piece[] = [];
  for (const [index, command] of value.split(PATH_COMMAND).entries()) {
    const words = command.trim().split(/\s+/);
    if (words[0] === "") continue;
    if (index > 0) out.push(soft(" ", indent));
    for (const [at, word] of words.entries()) {
      if (at > 0) out.push(soft(" ", indent));
      out.push(text(word));
    }
  }
  return out;
}

function listPieces(value: string, indent: number): Piece[] {
  return value
    .trim()
    .split(/\s+/)
    .flatMap((word, at): Piece[] => (at > 0 ? [soft(" ", indent), text(word)] : [text(word)]));
}

function attributePieces(attribute: StartTagAttribute, indent: number): Piece[] {
  const { name, value } = attribute;
  if (value === null) return [text(name)];
  const quote = !value.includes('"') ? '"' : !value.includes("'") ? "'" : "";
  const key = name.toLowerCase();
  const inner =
    key === "style"
      ? styleValuePieces(value, indent + 1)
      : key === "d"
        ? pathDataPieces(value, indent + 1)
        : key === "points"
          ? listPieces(value, indent + 1)
          : [text(value)];
  return [text(`${name}=${quote}`), ...inner, text(quote)];
}

/** The start tag at `at` as pieces: a break before each attribute, and inside the values that allow one. */
export function startTagPieces(source: string, at: number, depth: number): Piece[] {
  const tag = scanStartTag(source, at);
  const indent = depth + 1;
  const out: Piece[] = [text(`<${source.slice(at + 1, at + 1 + tag.tag.length)}`)];
  for (const attribute of tag.list)
    out.push(soft(" ", indent), ...attributePieces(attribute, indent));
  out.push(text(tag.selfClosing ? "/>" : ">"));
  return out;
}
