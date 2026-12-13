/**
 * Indentation-aware YAML subset for SKILL.md / plugin frontmatter.
 *
 * Covers what skill authors actually write: nested block mappings and
 * sequences (including sequences of mappings — `hooks:`), flow collections
 * with quote- and paren-aware splitting (`[Read, Bash(git add, git commit)]`),
 * plain / single- / double-quoted scalars with escapes and line folding,
 * multi-line plain scalars, literal / folded block scalars with chomping, and
 * comments. Anchors, aliases, tags and multi-document streams are out of scope
 * and degrade to plain text.
 *
 * Never throws on malformed input: an unparseable line is skipped, so a bad
 * key costs that key, not the whole skill.
 */

import { parseFlowCollection, scanFlowEnd } from "./yaml-subset-flow.js";
import { findClosingQuote, foldQuotedLines, unescapeDoubleQuoted } from "./yaml-subset-scalars.js";

export type YamlScalarStyle = "plain" | "single" | "double" | "literal" | "folded";

/** Parsed node that keeps scalar source text (the projection needs it). */
export type YamlNode =
  | { kind: "scalar"; value: string; style: YamlScalarStyle }
  | { kind: "seq"; items: YamlNode[] }
  | { kind: "map"; entries: Map<string, YamlNode> }
  | { kind: "null" };

const NULL_NODE: YamlNode = { kind: "null" };

interface Line {
  indent: number;
  text: string;
}

function toLines(src: string): Line[] {
  return src
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((raw) => {
      // Tabs are invalid YAML indentation; treat each as two spaces (best effort).
      const expanded = raw.replace(/^[ \t]+/, (ws) => ws.replace(/\t/g, "  "));
      const indent = expanded.length - expanded.trimStart().length;
      return { indent, text: expanded.slice(indent).trimEnd() };
    });
}

const SEQ_ITEM_RE = /^-(?:\s|$)/;

/** `key:` / `"key":` at the start of a block line → [key, rest-after-colon]. */
export function matchMappingKey(text: string): [string, string] | null {
  if (!text || text.startsWith("#") || SEQ_ITEM_RE.test(text)) return null;
  const quote = text[0];
  if (quote === '"' || quote === "'") {
    const end = findClosingQuote(text, 0);
    if (end < 0) return null;
    const after = text.slice(end + 1);
    const m = /^\s*:(?:\s+|$)/.exec(after);
    if (!m) return null;
    const inner = text.slice(1, end);
    const key = quote === '"' ? unescapeDoubleQuoted(inner) : inner.replace(/''/g, "'");
    return [key, after.slice(m[0].length)];
  }
  if (/^[[\]{},|>&*!%@`]/.test(text)) return null;
  const m = /^(.*?)\s*:(?:\s+|$)/.exec(text);
  if (!m || !m[1] || /\s#/.test(m[1])) return null;
  return [m[1], text.slice(m[0].length)];
}

/** True when `rest` (text after a closing bracket/quote) holds more than whitespace or a ` # comment`. */
function hasTrailingContent(rest: string): boolean {
  return !/^(?:\s*|\s+#.*)$/s.test(rest);
}

/** Strip a trailing ` # comment` from a plain scalar. */
function stripPlainComment(text: string): string {
  if (text.startsWith("#")) return "";
  const m = /\s#/.exec(text);
  return (m ? text.slice(0, m.index) : text).trim();
}

class YamlSubsetParser {
  private pos = 0;
  constructor(private readonly lines: Line[]) {}

  parseDocument(): Map<string, YamlNode> {
    const out = new Map<string, YamlNode>();
    while (this.skipBlank()) {
      const { text } = this.lines[this.pos]!;
      // A stray top-level line is dropped alone: read as a plain scalar it would
      // swallow every key after it as its continuation.
      if (!SEQ_ITEM_RE.test(text) && !matchMappingKey(text)) {
        this.pos++;
        continue;
      }
      const start = this.pos;
      const node = this.parseNode(-1);
      if (node.kind === "map") for (const [k, v] of node.entries) out.set(k, v);
      if (this.pos === start) this.pos++;
    }
    return out;
  }

  /** Advance past blank and comment lines; false at end of input. */
  private skipBlank(): boolean {
    while (this.pos < this.lines.length) {
      const { text } = this.lines[this.pos]!;
      if (text && !text.startsWith("#")) return true;
      this.pos++;
    }
    return false;
  }

  /** A block node whose lines are indented deeper than `parentIndent`. */
  private parseNode(parentIndent: number): YamlNode {
    if (!this.skipBlank()) return NULL_NODE;
    const line = this.lines[this.pos]!;
    if (line.indent <= parentIndent) return NULL_NODE;
    if (SEQ_ITEM_RE.test(line.text)) return this.parseSequence(line.indent);
    if (matchMappingKey(line.text)) return this.parseMapping(line.indent);
    return this.parseInlineValue(line.text, parentIndent);
  }

  private parseMapping(indent: number): YamlNode {
    const entries = new Map<string, YamlNode>();
    while (this.skipBlank()) {
      const line = this.lines[this.pos]!;
      if (line.indent < indent) break;
      const kv = line.indent === indent ? matchMappingKey(line.text) : null;
      if (!kv) {
        if (line.indent === indent && SEQ_ITEM_RE.test(line.text)) break;
        this.pos++; // unparseable line inside a mapping: drop it, keep going
        continue;
      }
      const [key, rest] = kv;
      entries.set(key, this.parseEntryValue(rest, indent));
    }
    return { kind: "map", entries };
  }

  /** Value of `key: <rest>` for a key at column `indent`. */
  private parseEntryValue(rest: string, indent: number): YamlNode {
    if (stripPlainComment(rest) === "") {
      this.pos++;
      if (!this.skipBlank()) return NULL_NODE;
      const next = this.lines[this.pos]!;
      // `key:\n- item` — YAML allows a sequence at the key's own indent.
      if (next.indent === indent && SEQ_ITEM_RE.test(next.text)) {
        return this.parseSequence(indent);
      }
      return this.parseNode(indent);
    }
    return this.parseInlineValue(rest, indent);
  }

  private parseSequence(indent: number): YamlNode {
    const items: YamlNode[] = [];
    while (this.skipBlank()) {
      const line = this.lines[this.pos]!;
      if (line.indent !== indent || !SEQ_ITEM_RE.test(line.text)) {
        if (line.indent > indent) {
          this.pos++;
          continue;
        }
        break;
      }
      const rest = line.text.slice(1);
      const itemText = rest.trimStart();
      if (stripPlainComment(itemText) === "") {
        this.pos++;
        items.push(this.parseNode(indent));
        continue;
      }
      if (SEQ_ITEM_RE.test(itemText) || matchMappingKey(itemText)) {
        // `- key: v` / `- - x`: re-read the item as a block at its own column.
        const column = indent + 1 + (rest.length - itemText.length);
        this.lines[this.pos] = { indent: column, text: itemText };
        items.push(this.parseNode(indent));
        continue;
      }
      items.push(this.parseInlineValue(itemText, indent));
    }
    return { kind: "seq", items };
  }

  /**
   * A value that starts on the current line (after `key:` or `- `): block
   * scalar header, flow collection, quoted scalar, or (multi-line) plain.
   * Consumes every line it uses.
   */
  private parseInlineValue(text: string, parentIndent: number): YamlNode {
    const first = text[0];
    if (first === "|" || first === ">") {
      const header = /^([|>])([+-]?)(\d?)([+-]?)\s*(?:#.*)?$/.exec(text);
      if (header) return this.parseBlockScalar(header, parentIndent);
    }
    // `[BETA] Generates …` / `"Quoted" then text`: a flow collection or quoted
    // scalar followed by more text on its closing line is not one — the whole
    // value is a plain scalar (what authors mean, and what the old parser kept).
    const start = this.pos;
    const structured =
      first === "[" || first === "{"
        ? this.parseFlow(text, parentIndent)
        : first === '"' || first === "'"
          ? this.parseQuoted(text, parentIndent)
          : undefined;
    if (structured) return structured;
    this.pos = start;
    return this.parsePlain(text, parentIndent);
  }

  /** Flow collection, or null when the text is not one (the caller rewinds `pos`). */
  private parseFlow(text: string, parentIndent: number): YamlNode | null {
    let buffer = text;
    let end = scanFlowEnd(buffer);
    while (end < 0 && this.pos + 1 < this.lines.length) {
      const next = this.lines[this.pos + 1]!;
      // Continuation lines sit deeper than the key; a closing bracket may dedent.
      if (next.text && next.indent <= parentIndent && !/^[\]}]/.test(next.text)) break;
      this.pos++;
      buffer += ` ${next.text}`;
      end = scanFlowEnd(buffer);
    }
    if (end < 0 || hasTrailingContent(buffer.slice(end + 1))) return null;
    this.pos++;
    return parseFlowCollection(buffer.slice(0, end + 1));
  }

  /** Quoted scalar, or null when text follows the closing quote (the caller rewinds `pos`). */
  private parseQuoted(text: string, parentIndent: number): YamlNode | null {
    const style = text[0] === '"' ? "double" : "single";
    const parts = [text];
    let end = findClosingQuote(text, 0);
    while (end < 0 && this.pos + 1 < this.lines.length) {
      const next = this.lines[this.pos + 1]!;
      if (next.text && next.indent <= parentIndent) break;
      this.pos++;
      parts.push(next.text);
      end = findClosingQuote(parts.join("\n"), 0);
    }
    const joined = parts.join("\n");
    if (end >= 0 && hasTrailingContent(joined.slice(end + 1))) return null;
    this.pos++;
    const inner = end < 0 ? joined.slice(1) : joined.slice(1, end);
    const folded = foldQuotedLines(inner, style === "double");
    const value = style === "double" ? unescapeDoubleQuoted(folded) : folded.replace(/''/g, "'");
    return { kind: "scalar", value, style };
  }

  private parsePlain(text: string, parentIndent: number): YamlNode {
    const words = [stripPlainComment(text)];
    let pendingBreaks = 0;
    this.pos++;
    while (this.pos < this.lines.length) {
      const line = this.lines[this.pos]!;
      if (!line.text) {
        pendingBreaks++;
        this.pos++;
        continue;
      }
      if (line.indent <= parentIndent || line.text.startsWith("#")) break;
      const piece = stripPlainComment(line.text);
      words.push(pendingBreaks > 0 ? "\n".repeat(pendingBreaks) : " ", piece);
      pendingBreaks = 0;
      this.pos++;
      if (piece !== line.text) break; // a comment ends a plain scalar
    }
    return { kind: "scalar", value: words.join("").trim(), style: "plain" };
  }

  private parseBlockScalar(header: RegExpExecArray, parentIndent: number): YamlNode {
    const literal = header[1] === "|";
    const chomp = header[2] || header[4] || "";
    const explicit = header[3] ? Number(header[3]) : 0;
    this.pos++;
    let blockIndent = explicit > 0 ? Math.max(0, parentIndent) + explicit : -1;
    const raw: string[] = [];
    while (this.pos < this.lines.length) {
      const line = this.lines[this.pos]!;
      if (line.text) {
        if (blockIndent < 0) blockIndent = line.indent;
        if (line.indent < blockIndent || line.indent <= parentIndent) break;
        raw.push(" ".repeat(line.indent - blockIndent) + line.text);
      } else {
        raw.push("");
      }
      this.pos++;
    }
    let trailing = 0;
    while (raw.length > 0 && raw[raw.length - 1] === "") {
      raw.pop();
      trailing++;
    }
    const body = literal ? raw.join("\n") : foldBlockLines(raw);
    let value = body;
    if (body && chomp !== "-") value += "\n";
    if (chomp === "+") value += "\n".repeat(trailing);
    return { kind: "scalar", value, style: literal ? "literal" : "folded" };
  }
}

/** YAML folding for `>` blocks: single breaks → space, blank lines → newline. */
function foldBlockLines(lines: string[]): string {
  let out = "";
  let prevMoreIndented = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const moreIndented = /^\s/.test(line);
    if (i === 0) {
      out = line;
    } else if (line === "") {
      out += "\n";
    } else if (moreIndented || prevMoreIndented || lines[i - 1] === "") {
      out += (lines[i - 1] === "" ? "" : "\n") + line;
    } else {
      out += ` ${line}`;
    }
    if (line !== "") prevMoreIndented = moreIndented;
  }
  return out;
}

/** Parse a YAML block into a node tree (top level is always a mapping). */
export function parseYamlSubsetNodes(src: string): Map<string, YamlNode> {
  return new YamlSubsetParser(toLines(src)).parseDocument();
}

const NULL_RE = /^(?:~|null|Null|NULL)$/;
const BOOL_RE = /^(?:true|True|TRUE|false|False|FALSE)$/;
const INT_RE = /^[-+]?(?:0|[1-9][0-9_]*)$/;
const FLOAT_RE = /^[-+]?(?:\d[\d_]*)?\.\d+(?:[eE][-+]?\d+)?$|^[-+]?\d[\d_]*(?:\.\d*)?[eE][-+]?\d+$/;

/** YAML 1.2 core-schema resolution of a plain scalar. */
export function resolvePlainScalar(value: string): string | number | boolean | null {
  if (value === "" || NULL_RE.test(value)) return null;
  if (BOOL_RE.test(value)) return value.toLowerCase() === "true";
  if (INT_RE.test(value) || FLOAT_RE.test(value)) {
    const n = Number(value.replace(/_/g, ""));
    if (Number.isFinite(n)) return n;
  }
  return value;
}

/** Own data property, also for `__proto__`: a plain assignment there sets the prototype or drops the key. */
export function setOwnProperty(target: object, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true
  });
}

/** Node tree → plain JS values (mappings become objects, scalars are typed). */
export function yamlNodeToValue(node: YamlNode): unknown {
  switch (node.kind) {
    case "null":
      return null;
    case "scalar":
      return node.style === "plain" ? resolvePlainScalar(node.value) : node.value;
    case "seq":
      return node.items.map(yamlNodeToValue);
    case "map": {
      const out: Record<string, unknown> = {};
      for (const [k, v] of node.entries) setOwnProperty(out, k, yamlNodeToValue(v));
      return out;
    }
  }
}

/** Parse a YAML block into nested plain values. Never throws. */
export function parseYamlSubset(src: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of parseYamlSubsetNodes(src)) setOwnProperty(out, k, yamlNodeToValue(v));
  return out;
}
