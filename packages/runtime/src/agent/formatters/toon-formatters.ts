/**
 * TOON (Token-Oriented Object Notation) — the one encoder and table decoder.
 *
 * Follows the TOON spec (github.com/toon-format/spec): YAML-shaped `key: value`
 * objects with two-space indentation, inline primitive arrays `key[N]: a,b`,
 * tabular arrays `key[N]{f1,f2}:` for uniform arrays of flat objects, and the
 * `- item` list form for everything else. A non-comma delimiter is declared in
 * the bracket (`[N\t]`, `[N|]`). Strings are quoted only when a decoder could
 * misread them (see `needsQuotes`).
 *
 * Model context (the TOON setting) and GUI summaries both encode through
 * here; citations, prefetch and display actions decode tables through
 * `parseToonTables` — no second reader.
 */

type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
type JsonObject = { [key: string]: JsonValue };

const INDENT = "  ";

export function formatToon(data: unknown, delim = ","): string {
  const value = normalizeJson(data) ?? null;
  if (isPrimitive(value)) return encodePrimitive(value, delim);
  const lines: string[] = [];
  if (Array.isArray(value)) encodeArray("", value, 0, lines, delim);
  else encodeObjectFields(value, 0, lines, delim);
  return lines.join("\n");
}

/**
 * Tabular TOON for a uniform array of flat objects — the spec's headline token
 * saving. Returns null when the rows are not tabular so the caller can fall
 * back (`formatToon` picks the list form on its own).
 */
export function formatToonTable(data: unknown[], delim = ","): string | null {
  const rows = normalizeJson(data);
  if (!Array.isArray(rows) || tabularFields(rows) === null) return null;
  const lines: string[] = [];
  encodeArray("", rows, 0, lines, delim);
  return lines.join("\n");
}

/**
 * Give every row the same key set (first-seen order) so a producer's optional
 * fields do not demote a result list from the tabular form. Missing cells get
 * `fill`.
 */
export function padToonRows(
  rows: readonly object[],
  fill: JsonPrimitive = ""
): Record<string, unknown>[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    for (const [key, value] of Object.entries(row)) {
      if (value === undefined || seen.has(key)) continue;
      seen.add(key);
      keys.push(key);
    }
  }
  return rows.map((row) => {
    const record = row as Record<string, unknown>;
    return Object.fromEntries(
      keys.map((key) => [key, record[key] === undefined ? fill : record[key]])
    );
  });
}

// ── encoding ────────────────────────────────────────────────────────────────

/** JSON.stringify semantics: toJSON, dropped undefined fields, null for NaN. */
function normalizeJson(value: unknown): JsonValue | undefined {
  if (value === null) return null;
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return Object.is(value, -0) ? 0 : value;
  }
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map((item) => normalizeJson(item) ?? null);
  if (typeof value === "object") {
    const withJson = value as { toJSON?: () => unknown };
    if (typeof withJson.toJSON === "function") return normalizeJson(withJson.toJSON());
    const out: JsonObject = {};
    for (const [key, item] of Object.entries(value)) {
      const normalized = normalizeJson(item);
      if (normalized !== undefined) out[key] = normalized;
    }
    return out;
  }
  return undefined;
}

function isPrimitive(value: JsonValue): value is JsonPrimitive {
  return value === null || typeof value !== "object";
}

function encodeObjectFields(obj: JsonObject, level: number, lines: string[], delim: string): void {
  const indent = INDENT.repeat(level);
  for (const [rawKey, value] of Object.entries(obj)) {
    const key = encodeKey(rawKey);
    if (isPrimitive(value)) {
      lines.push(`${indent}${key}: ${encodePrimitive(value, delim)}`);
    } else if (Array.isArray(value)) {
      encodeArray(key, value, level, lines, delim);
    } else {
      lines.push(`${indent}${key}:`);
      encodeObjectFields(value, level + 1, lines, delim);
    }
  }
}

function encodeArray(
  key: string,
  items: JsonValue[],
  level: number,
  lines: string[],
  delim: string
): void {
  const indent = INDENT.repeat(level);
  const length = `${items.length}${delim === "," ? "" : delim}`;
  if (items.length === 0) {
    lines.push(`${indent}${key}[0]:`);
    return;
  }
  if (items.every(isPrimitive)) {
    const cells = items.map((item) => encodePrimitive(item, delim));
    lines.push(`${indent}${key}[${length}]: ${cells.join(delim)}`);
    return;
  }
  const fields = tabularFields(items);
  if (fields) {
    lines.push(`${indent}${key}[${length}]{${fields.map(encodeKey).join(delim)}}:`);
    const rowIndent = INDENT.repeat(level + 1);
    for (const item of items as JsonObject[]) {
      const cells = fields.map((field) => encodePrimitive(item[field] as JsonPrimitive, delim));
      lines.push(`${rowIndent}${cells.join(delim)}`);
    }
    return;
  }
  lines.push(`${indent}${key}[${length}]:`);
  for (const item of items) encodeListItem(item, level + 1, lines, delim);
}

/**
 * List item at `level`: the item is encoded one level deeper, then its first
 * line moves onto the hyphen — later object fields line up with the first key.
 */
function encodeListItem(item: JsonValue, level: number, lines: string[], delim: string): void {
  const hyphen = `${INDENT.repeat(level)}- `;
  if (isPrimitive(item)) {
    lines.push(`${hyphen}${encodePrimitive(item, delim)}`);
    return;
  }
  const nested: string[] = [];
  if (Array.isArray(item)) encodeArray("", item, level + 1, nested, delim);
  else encodeObjectFields(item, level + 1, nested, delim);
  const [first, ...rest] = nested;
  if (first === undefined) {
    lines.push(hyphen.trimEnd());
    return;
  }
  lines.push(`${hyphen}${first.slice(INDENT.length * (level + 1))}`, ...rest);
}

/** Field order of the first row when every row is a flat object with the same keys. */
function tabularFields(items: JsonValue[]): string[] | null {
  const first = items[0];
  if (first === undefined || isPrimitive(first) || Array.isArray(first)) return null;
  const fields = Object.keys(first);
  if (fields.length === 0) return null;
  for (const item of items) {
    if (isPrimitive(item) || Array.isArray(item)) return null;
    const keys = Object.keys(item);
    if (keys.length !== fields.length) return null;
    for (const field of fields) {
      if (!(field in item) || !isPrimitive(item[field] as JsonValue)) return null;
    }
  }
  return fields;
}

function encodePrimitive(value: JsonPrimitive, delim: string): string {
  if (value === null) return "null";
  if (typeof value === "boolean") return String(value);
  if (typeof value === "number") return encodeNumber(value);
  return needsQuotes(value, delim) ? quote(value) : value;
}

/** Canonical decimal — TOON has no exponent form. */
function encodeNumber(value: number): string {
  const text = String(value);
  if (!/e/i.test(text)) return text;
  return value.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 100 });
}

const NUMERIC_LIKE = /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i;
const LEADING_ZERO = /^0\d+$/;
const STRUCTURAL = /[:"\\[\]{}\u0000-\u001f\u007f]/;

function needsQuotes(value: string, delim: string): boolean {
  return (
    value === "" ||
    value !== value.trim() ||
    value === "true" ||
    value === "false" ||
    value === "null" ||
    NUMERIC_LIKE.test(value) ||
    LEADING_ZERO.test(value) ||
    STRUCTURAL.test(value) ||
    value.includes(delim) ||
    value.startsWith("-")
  );
}

function quote(value: string): string {
  const escaped = value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
  return `"${escaped}"`;
}

const SAFE_KEY = /^[A-Za-z_][A-Za-z0-9_.]*$/;

function encodeKey(key: string): string {
  return SAFE_KEY.test(key) ? key : quote(key);
}

// ── decoding (tables only) ─────────────────────────────────────────────────

export interface ToonTable {
  /** Field name before the bracket, or null for a root / list-item table. */
  key: string | null;
  fields: string[];
  /** Cell text per row: quoted cells unescaped, an unquoted `null` read as "". */
  rows: Record<string, string>[];
}

const TABLE_HEADER =
  /^( *)(?:- )?("(?:[^"\\]|\\.)*"|[A-Za-z_][A-Za-z0-9_.]*)?\[(\d+)([\t|]?)\]\{(.*)\}:[ \t]*$/;

/**
 * Every tabular array in `text`, in document order. Rows are the lines
 * indented deeper than their header; a table ends at the first line that is
 * not. Non-table TOON and surrounding prose are skipped.
 */
export function parseToonTables(text: string): ToonTable[] {
  const lines = text.split(/\r?\n/);
  const tables: ToonTable[] = [];
  for (let i = 0; i < lines.length; i++) {
    const header = TABLE_HEADER.exec(lines[i] ?? "");
    if (!header) continue;
    const headerIndent = header[1]?.length ?? 0;
    const delim = header[4] || ",";
    const fields = splitDelimited(header[5] ?? "", delim);
    const declared = Number(header[3]);
    const rows: Record<string, string>[] = [];
    let j = i + 1;
    for (; j < lines.length && rows.length < declared; j++) {
      const line = lines[j] ?? "";
      const indent = line.length - line.trimStart().length;
      if (line.trim() === "" || indent <= headerIndent) break;
      const cells = splitDelimited(line.slice(indent), delim);
      rows.push(Object.fromEntries(fields.map((field, index) => [field, cells[index] ?? ""])));
    }
    const rawKey = header[2];
    tables.push({
      key: rawKey === undefined ? null : unquoteKey(rawKey),
      fields,
      rows
    });
    i = j - 1;
  }
  return tables;
}

function unquoteKey(key: string): string {
  return key.startsWith('"') ? (splitDelimited(key, ",")[0] ?? key) : key;
}

function splitDelimited(row: string, delim: string): string[] {
  const cells: string[] = [];
  let i = 0;
  for (;;) {
    while (delim !== " " && row[i] === " ") i++;
    if (row[i] === '"') {
      let text = "";
      let j = i + 1;
      while (j < row.length && row[j] !== '"') {
        if (row[j] === "\\" && j + 1 < row.length) {
          const escaped = row[j + 1];
          text +=
            escaped === "n" ? "\n" : escaped === "r" ? "\r" : escaped === "t" ? "\t" : escaped;
          j += 2;
        } else {
          text += row[j];
          j++;
        }
      }
      cells.push(text);
      const next = row.indexOf(delim, j + 1);
      if (next === -1) break;
      i = next + delim.length;
      continue;
    }
    const next = row.indexOf(delim, i);
    const bare = (next === -1 ? row.slice(i) : row.slice(i, next)).trim();
    cells.push(bare === "null" ? "" : bare);
    if (next === -1) break;
    i = next + delim.length;
  }
  return cells;
}
