/**
 * The selector grammar of a design edit: exactly what the page picker emits
 * (`pickedElementSelector`) — type, `#id`, `.class`, structural pseudo-classes,
 * joined by child (`>`) or descendant (space) combinators. The text of an
 * accepted selector is written into the page's `<style>` block, so anything
 * the grammar does not name — braces, `;`, `<`, comments, quotes, attribute
 * selectors, escapes of markup characters — is refused rather than filtered.
 */

export type SelectorPseudo =
  | { name: "nth-of-type" | "nth-child"; n: number }
  | { name: "first-child" | "last-child" | "first-of-type" | "last-of-type" | "root" };

export type SelectorPart =
  | { kind: "type"; name: string }
  | { kind: "id"; value: string }
  | { kind: "class"; value: string }
  | { kind: "pseudo"; pseudo: SelectorPseudo };

export interface SelectorCompound {
  /** How this compound relates to the previous one; absent on the first. */
  combinator?: "child" | "descendant";
  parts: SelectorPart[];
}

const MAX_SELECTOR_LENGTH = 512; // @provenance cap
const MAX_COMPOUNDS = 24; // @provenance cap
const MAX_NTH = 9999; // @provenance cap

const SIMPLE_PSEUDOS = ["first-child", "last-child", "first-of-type", "last-of-type", "root"];

const isIdentChar = (code: number): boolean =>
  code >= 0x80 ||
  (code >= 48 && code <= 57) ||
  (code >= 65 && code <= 90) ||
  (code >= 97 && code <= 122) ||
  code === 45 ||
  code === 95;

const isHexDigit = (char: string): boolean => /^[0-9a-fA-F]$/.test(char);

/** Characters a `\` may escape: anything that cannot end the rule, the block or the element. */
const ESCAPABLE = /^[!#$%&()+,.:=?@[\]^`|~ ]$/;

class Reader {
  pos = 0;
  constructor(readonly text: string) {}

  peek(): string {
    return this.text[this.pos] ?? "";
  }

  done(): boolean {
    return this.pos >= this.text.length;
  }

  skipSpaces(): boolean {
    const start = this.pos;
    while (this.peek() === " " || this.peek() === "\t") this.pos += 1;
    return this.pos > start;
  }

  /** An identifier with its escapes resolved; null when none starts here or an escape is unsafe. */
  ident(): string | null {
    let out = "";
    for (;;) {
      const char = this.peek();
      if (char === "\\") {
        const next = this.text[this.pos + 1] ?? "";
        if (isHexDigit(next)) {
          let hex = "";
          this.pos += 1;
          while (hex.length < 6 && isHexDigit(this.peek())) {
            hex += this.peek();
            this.pos += 1;
          }
          if (this.peek() === " ") this.pos += 1;
          const code = Number.parseInt(hex, 16);
          out += code === 0 || code > 0x10ffff ? "�" : String.fromCodePoint(code);
        } else if (ESCAPABLE.test(next)) {
          out += next;
          this.pos += 2;
        } else {
          return null;
        }
      } else if (char && isIdentChar(char.codePointAt(0)!)) {
        out += char;
        this.pos += 1;
      } else {
        break;
      }
    }
    return out || null;
  }
}

function readPseudo(reader: Reader): SelectorPseudo | null {
  const name = reader.ident()?.toLowerCase();
  if (!name) return null;
  if (SIMPLE_PSEUDOS.includes(name)) return { name } as SelectorPseudo;
  if (name !== "nth-of-type" && name !== "nth-child") return null;
  if (reader.peek() !== "(") return null;
  reader.pos += 1;
  reader.skipSpaces();
  let digits = "";
  while (/^[0-9]$/.test(reader.peek())) {
    digits += reader.peek();
    reader.pos += 1;
  }
  reader.skipSpaces();
  if (reader.peek() !== ")") return null;
  reader.pos += 1;
  const n = Number(digits);
  return digits && n >= 1 && n <= MAX_NTH ? { name, n } : null;
}

function readCompound(reader: Reader): SelectorPart[] | null {
  const parts: SelectorPart[] = [];
  let universal = false;
  if (reader.peek() === "*") {
    reader.pos += 1;
    universal = true;
  } else if (/^[A-Za-z]$/.test(reader.peek())) {
    const name = reader.ident();
    if (!name) return null;
    parts.push({ kind: "type", name: name.toLowerCase() });
  }
  for (;;) {
    const marker = reader.peek();
    if (marker === "#" || marker === ".") {
      reader.pos += 1;
      const value = reader.ident();
      if (!value) return null;
      parts.push(marker === "#" ? { kind: "id", value } : { kind: "class", value });
    } else if (marker === ":") {
      reader.pos += 1;
      const pseudo = readPseudo(reader);
      if (!pseudo) return null;
      parts.push({ kind: "pseudo", pseudo });
    } else {
      break;
    }
  }
  return parts.length > 0 || universal ? parts : null;
}

/** The selector as compounds, or null when it uses anything outside the grammar. */
export function parseEditSelector(selector: string): SelectorCompound[] | null {
  if (selector.length === 0 || selector.length > MAX_SELECTOR_LENGTH) return null;
  const reader = new Reader(selector.trim());
  const compounds: SelectorCompound[] = [];
  let combinator: SelectorCompound["combinator"];
  while (!reader.done()) {
    const parts = readCompound(reader);
    if (!parts || compounds.length >= MAX_COMPOUNDS) return null;
    compounds.push({ ...(combinator ? { combinator } : {}), parts });
    combinator = undefined;
    const spaced = reader.skipSpaces();
    if (reader.done()) break;
    if (reader.peek() === ">") {
      reader.pos += 1;
      reader.skipSpaces();
      combinator = "child";
    } else if (spaced) {
      combinator = "descendant";
    } else {
      return null;
    }
  }
  return compounds.length > 0 && !combinator ? compounds : null;
}
