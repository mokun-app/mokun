/**
 * Document refs — ONE address grammar for every plane. Search hits, read units, analysis rows, edits and citations all
 * carry and accept the same string, so a small model only has to COPY it:
 *
 *   Lizenzen.xlsx#Kosten!A14:F14     sheet range (cell / column / row ranges)
 *   Kosten.csv#A14                   single-table file (no sheet name)
 *   Bericht.pdf#p=4   #p=4-6         page(s)
 *   Deck.pptx#slide=7                slide
 *   Vertrag.docx#table=2             docx table
 *   Vertrag.docx#section=3           docx section (heading split)
 *   Call.m4a#t=00:12:30              media timestamp
 *   Archiv.mbox#msg=17&att=1         message / attachment
 *   Bericht.pdf#offset=812           line window continuation of a long read
 *
 * Coercion accepts the obvious model/user variants: `page 4`, `p. 4`, `S.4`,
 * `Seite 4`, `slide 7`, `Folie 7`, `table 2`, `Tabelle 2`, an unquoted sheet
 * name with spaces, `sheet=Kosten&range=A1:B2`.
 */

export type RefAnchor =
  | { kind: "range"; sheet?: string; range: string }
  | { kind: "page"; from: number; to: number }
  | { kind: "slide"; index: number }
  | { kind: "table"; index: number }
  | { kind: "section"; index: number }
  | { kind: "time"; seconds: number }
  | { kind: "message"; index: number; attachment?: number }
  | { kind: "offset"; line: number };

export interface ParsedDocumentRef {
  /** File part (may be empty when only an anchor was given). */
  file: string;
  anchor: RefAnchor | null;
}

const CELL_RE = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/;
const RANGE_RE =
  /^(?:\$?[A-Za-z]{1,3}\$?\d{1,7}(?::\$?[A-Za-z]{1,3}\$?\d{1,7})?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\d{1,7}:\d{1,7})$/;

/** Column letters → 1-based index (A=1, Z=26, AA=27). */
export function columnIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

/** 1-based index → column letters. */
export function columnLetters(index: number): string {
  let n = Math.max(1, Math.floor(index));
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export interface CellBounds {
  firstRow: number;
  lastRow: number;
  firstCol: number;
  lastCol: number;
}

/** Parse `A14:F14` / `A14` / `A:C` / `14:20` into bounds (open ends = Infinity). */
export function parseRangeBounds(range: string): CellBounds | null {
  const clean = range.replace(/\$/g, "").trim();
  if (!RANGE_RE.test(clean)) return null;
  const [a, b = a] = clean.split(":") as [string, string?];
  const endpoint = (part: string) => {
    const cell = CELL_RE.exec(part);
    if (cell) return { col: columnIndex(cell[1]!), row: Number(cell[2]) };
    if (/^[A-Za-z]+$/.test(part)) return { col: columnIndex(part), row: null };
    return { col: null, row: Number(part) };
  };
  const start = endpoint(a);
  const end = endpoint(b);
  const firstRow = start.row ?? 1;
  const lastRow = end.row ?? Number.POSITIVE_INFINITY;
  const firstCol = start.col ?? 1;
  const lastCol = end.col ?? Number.POSITIVE_INFINITY;
  return {
    firstRow: Math.min(firstRow, lastRow),
    lastRow: Math.max(firstRow, lastRow),
    firstCol: Math.min(firstCol, lastCol),
    lastCol: Math.max(firstCol, lastCol)
  };
}

export function formatRange(bounds: CellBounds): string {
  const a = `${columnLetters(bounds.firstCol)}${bounds.firstRow}`;
  const lastCol = Number.isFinite(bounds.lastCol) ? bounds.lastCol : bounds.firstCol;
  const lastRow = Number.isFinite(bounds.lastRow) ? bounds.lastRow : bounds.firstRow;
  const b = `${columnLetters(lastCol)}${lastRow}`;
  return a === b ? a : `${a}:${b}`;
}

function quoteSheet(sheet: string): string {
  return /^[A-Za-z0-9_.]+$/.test(sheet) ? sheet : `'${sheet.replace(/'/g, "''")}'`;
}

/** Canonical anchor spelling (without the leading `#`). */
export function formatRefAnchor(anchor: RefAnchor): string {
  switch (anchor.kind) {
    case "range":
      return anchor.sheet ? `${quoteSheet(anchor.sheet)}!${anchor.range}` : anchor.range;
    case "page":
      return anchor.from === anchor.to ? `p=${anchor.from}` : `p=${anchor.from}-${anchor.to}`;
    case "slide":
      return `slide=${anchor.index}`;
    case "table":
      return `table=${anchor.index}`;
    case "section":
      return `section=${anchor.index}`;
    case "time": {
      const h = Math.floor(anchor.seconds / 3600);
      const m = Math.floor((anchor.seconds % 3600) / 60);
      const s = Math.floor(anchor.seconds % 60);
      const pad = (n: number) => String(n).padStart(2, "0");
      return `t=${pad(h)}:${pad(m)}:${pad(s)}`;
    }
    case "message":
      return anchor.attachment !== undefined
        ? `msg=${anchor.index}&att=${anchor.attachment}`
        : `msg=${anchor.index}`;
    case "offset":
      return `offset=${anchor.line}`;
  }
}

/** `file#anchor` (file only when the anchor is null). */
export function formatDocumentRef(file: string, anchor: RefAnchor | null): string {
  return anchor ? `${file}#${formatRefAnchor(anchor)}` : file;
}

function positiveInt(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? n : null;
}

function parseTime(raw: string): number | null {
  const parts = raw.split(":").map((part) => Number(part));
  if (parts.length < 1 || parts.length > 3 || parts.some((n) => !Number.isFinite(n) || n < 0)) {
    return null;
  }
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

function parseKeyValueAnchor(raw: string): RefAnchor | null {
  const params = new Map<string, string>();
  for (const part of raw.split("&")) {
    const eq = part.indexOf("=");
    if (eq <= 0) return null;
    params.set(part.slice(0, eq).trim().toLowerCase(), part.slice(eq + 1).trim());
  }
  const page = params.get("p") ?? params.get("page");
  if (page !== undefined) {
    const m = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(page);
    const from = positiveInt(m?.[1]);
    if (!from) return null;
    const to = positiveInt(m?.[2]) ?? from;
    return { kind: "page", from: Math.min(from, to), to: Math.max(from, to) };
  }
  const slide = positiveInt(params.get("slide"));
  if (slide) return { kind: "slide", index: slide };
  const table = positiveInt(params.get("table"));
  if (table) return { kind: "table", index: table };
  const section = positiveInt(params.get("section"));
  if (section) return { kind: "section", index: section };
  const line = positiveInt(params.get("offset") ?? params.get("line"));
  if (line) return { kind: "offset", line };
  const time = params.get("t");
  if (time !== undefined) {
    const seconds = parseTime(time);
    return seconds === null ? null : { kind: "time", seconds };
  }
  const msg = positiveInt(params.get("msg"));
  if (msg) {
    const att = positiveInt(params.get("att"));
    return { kind: "message", index: msg, ...(att ? { attachment: att } : {}) };
  }
  const sheet = params.get("sheet");
  const range = params.get("range");
  if (sheet !== undefined || range !== undefined) {
    const cleanRange = (range ?? "").replace(/\$/g, "").toUpperCase();
    if (range !== undefined && !parseRangeBounds(cleanRange)) return null;
    return {
      kind: "range",
      ...(sheet ? { sheet: unquoteSheet(sheet) } : {}),
      range: cleanRange || "A1"
    };
  }
  return null;
}

/** The sheet name a `'…'` spelling stands for; any other text as it is, trimmed. */
export function unquoteSheet(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

/**
 * A numbered unit in any language's wording — "page 4", "S. 4-6", "Folie 7",
 * "diapositiva 7", "第4页": a short word (or none) and a number or range. The
 * word is not read: the anchor is the document's numbered unit (a page, or
 * the slide / section of a document without pages — `unitsForAnchor`).
 * Tables are addressed canonically (`table=2`).
 */
function parseLooseAnchor(raw: string): RefAnchor | null {
  const text = raw.trim();
  // A word needs a separator before its number — "A14" is a cell, not page 14.
  const numbered =
    /^(?:\p{L}{1,12}(?:\.\s*|\s+)|第\s*)?(\d+)(?:\s*[-–]\s*(\d+))?(?:\s*\p{L}{1,4}\.?)?$/u.exec(
      text
    );
  if (!numbered) return null;
  const from = Number(numbered[1]);
  const to = numbered[2] ? Number(numbered[2]) : from;
  if (from < 1 || to < 1) return null;
  return { kind: "page", from: Math.min(from, to), to: Math.max(from, to) };
}

/** Parse the part after `#` (or a bare anchor). */
export function parseRefAnchor(raw: string): RefAnchor | null {
  const text = raw.trim().replace(/^#/, "");
  if (!text) return null;
  const loose = parseLooseAnchor(text);
  if (loose) return loose;
  if (/^[A-Za-z]+=/.test(text)) return parseKeyValueAnchor(text);
  // Sheet!Range (sheet may be quoted or contain spaces), or a bare range.
  const bangAt = text.lastIndexOf("!");
  if (bangAt > 0) {
    const sheet = unquoteSheet(text.slice(0, bangAt));
    const range = text
      .slice(bangAt + 1)
      .replace(/\$/g, "")
      .trim()
      .toUpperCase();
    if (sheet && parseRangeBounds(range)) return { kind: "range", sheet, range };
    return null;
  }
  const bare = text.replace(/\$/g, "").toUpperCase();
  if (parseRangeBounds(bare)) return { kind: "range", range: bare };
  return null;
}

/**
 * `file#'sheet'!range` (or the bare `'sheet'!range`): the quotes bound the
 * sheet name, so a `#` inside it separates nothing.
 */
const QUOTED_SHEET_TAIL_RE = /(?:^|#)('(?:[^']|'')*'![^!#']*)$/;

/**
 * Split `file#anchor`. A quoted sheet tail is the anchor; else the LAST `#`
 * whose tail parses as one wins, so a file name that itself contains `#` still
 * resolves. A string without a parseable anchor is all file.
 */
export function parseDocumentRef(input: string): ParsedDocumentRef {
  const text = input.trim();
  const quoted = QUOTED_SHEET_TAIL_RE.exec(text);
  const sheetRange = quoted ? parseRefAnchor(quoted[1]!) : null;
  if (quoted && sheetRange) {
    return { file: text.slice(0, quoted.index).trim(), anchor: sheetRange };
  }
  for (let at = text.lastIndexOf("#"); at >= 0; at = text.lastIndexOf("#", at - 1)) {
    const anchor = parseRefAnchor(text.slice(at + 1));
    if (anchor) return { file: text.slice(0, at).trim(), anchor };
    if (at === 0) break;
  }
  return { file: text, anchor: null };
}

/** Normalize any accepted spelling to the canonical `file#anchor`. */
export function normalizeDocumentRef(input: string): string {
  const parsed = parseDocumentRef(input);
  return formatDocumentRef(parsed.file, parsed.anchor);
}
