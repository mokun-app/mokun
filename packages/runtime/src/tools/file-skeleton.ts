/**
 * File skeleton — signatures without implementation bodies. The parse tree of
 * `symbols/` serves every language it has a query for; the regex scan below is
 * the fallback for the rest and for files the parser cannot take.
 */

import path from "node:path";
import type { Node } from "web-tree-sitter";
import { loadRequiredLanguageParsers } from "../symbols/language-parser.js";
import { escapeRegExp } from "../utils/literal-string.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { truncate } from "../utils/text-utils.js";

/** @provenance cap — larger sources go to the regex scan; a parse stays well under a frame on files this size. */
const MAX_PARSE_CHARS = 500_000;
/** @provenance design — one signature line, decorators included; a longer one is cut with an ellipsis. */
const MAX_SIGNATURE_CHARS = 240;
/** @provenance design — spaces of indentation per nesting level. */
const INDENT_WIDTH = 2;

/** What a skeleton says for a file without one definition (prose, data, config). */
export const NO_DEFINITIONS = "(no definitions found)";
/** Nodes that wrap a declaration with its `export` / decorators. */
const WRAPPER_TYPES = new Set([
  "export_statement",
  "export_declaration",
  "ambient_declaration",
  "decorated_definition",
  "type_declaration"
]);
/** Grammar node types that hold members but carry no name capture of their own (Rust `impl_item`). */
const CONTAINER_NODE =
  /impl|extension|namespace|module|class|interface|trait|object|struct|enum|protocol/;
const CALLABLE_KINDS = new Set(["function", "method"]);
const BODY_TYPE_NODE = /struct_type|interface_type/;

interface SkeletonEntry {
  node: Node;
  kind: string;
}

const DEFINITION_PATTERNS: RegExp[] = [
  /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+[\w$<>,\s:]*\(/,
  /^\s*(?:export\s+)?(?:const|let|var)\s+[\w$]+\s*=\s*(?:async\s+)?\(/,
  /^\s*(?:export\s+)?(?:const|let|var)\s+[\w$]+\s*=\s*(?:async\s+)?function\b/,
  /^\s*(?:export\s+)?class\s+\w+/,
  /^\s*(?:export\s+)?(?:interface|type|enum)\s+\w+/,
  /^\s*(?:public|private|protected|static|\s)*[\w<>,\s]+\s+\w+\s*\([^)]*\)\s*(?::\s*[\w<>,\s[\]|&]+)?\s*[{;]/,
  /^\s*def\s+\w+\s*\(/,
  /^\s*async\s+def\s+\w+\s*\(/,
  /^\s*class\s+\w+/,
  /^\s*func\s+(?:\([^)]*\)\s*)?\w+\s*\(/,
  /^\s*type\s+\w+\s+(?:struct|interface)\b/,
  /^\s*fn\s+\w+/,
  /^\s*(?:pub\s+)?(?:async\s+)?fn\s+\w+/,
  /^\s*(?:public|private|internal|open)\s+(?:class|interface|object|fun)\s+\w+/
];

const SKIP_PATTERNS: RegExp[] = [
  /^\s*\/\//,
  /^\s*\/\*/,
  /^\s*\*/,
  /^\s*#/,
  /^\s*import\s+/,
  /^\s*export\s+[{*]/,
  /^\s*from\s+['"]/,
  /^\s*package\s+/,
  /^\s*using\s+/
];

function isDefinitionLine(line: string): boolean {
  const trimmed = line.trimEnd();
  if (!trimmed || trimmed === "{" || trimmed === "}" || trimmed === "};") return false;
  if (SKIP_PATTERNS.some((re) => re.test(trimmed))) return false;
  if (DEFINITION_PATTERNS.some((re) => re.test(trimmed))) return true;
  if (/\bfunction\s+[\w$]+/.test(trimmed)) return true;
  if (/\bclass\s+\w+/.test(trimmed)) return true;
  if (/\b(interface|type|enum)\s+\w+/.test(trimmed)) return true;
  if (/\bdef\s+\w+/.test(trimmed)) return true;
  if (/\bfunc\s+\w+/.test(trimmed)) return true;
  if (/\bfn\s+\w+/.test(trimmed)) return true;
  return false;
}

export function extractRegexSkeleton(content: string): string {
  const lines = content.split(/\r?\n/);
  const skeleton: string[] = [];
  let braceDepth = 0;
  let inDefinition = false;

  for (const line of lines) {
    const trimmed = line.trimEnd();
    if (!trimmed) continue;

    if (isDefinitionLine(trimmed)) {
      skeleton.push(trimmed.endsWith("{") ? trimmed : `${trimmed} { ... }`);
      inDefinition = true;
      braceDepth = (trimmed.match(/{/g) ?? []).length - (trimmed.match(/}/g) ?? []).length;
      if (braceDepth <= 0 && !trimmed.includes("{")) {
        inDefinition = false;
        braceDepth = 0;
      }
      continue;
    }

    if (inDefinition && braceDepth > 0) {
      braceDepth += (trimmed.match(/{/g) ?? []).length - (trimmed.match(/}/g) ?? []).length;
      if (braceDepth <= 0) inDefinition = false;
    }
  }

  return skeleton.length > 0 ? skeleton.join("\n") : NO_DEFINITIONS;
}

function declarationOf(node: Node): Node {
  let inner = node;
  while (WRAPPER_TYPES.has(inner.type)) {
    const next =
      inner.childForFieldName("definition") ??
      inner.childForFieldName("declaration") ??
      (inner.type === "type_declaration" ? inner.namedChild(0) : null);
    if (!next) break;
    inner = next;
  }
  return inner;
}

function outermostWrapper(node: Node): Node {
  let outer = node;
  // A grouped Go `type ( … )` keeps one entry per spec.
  while (
    outer.parent &&
    WRAPPER_TYPES.has(outer.parent.type) &&
    (outer.parent.type !== "type_declaration" || outer.parent.namedChildCount === 1)
  ) {
    outer = outer.parent;
  }
  return outer;
}

/** Where the implementation begins, so the signature ends right before it. */
function bodyStart(node: Node): number | null {
  const direct = node.childForFieldName("body");
  if (direct) return direct.startIndex;
  for (const child of node.namedChildren) {
    const arrowBody = child?.childForFieldName("value")?.childForFieldName("body");
    if (arrowBody) return arrowBody.startIndex;
  }
  const typed = node.childForFieldName("type");
  if (typed && BODY_TYPE_NODE.test(typed.type)) return typed.namedChild(0)?.startIndex ?? null;
  return null;
}

function collectEntries(
  root: Node,
  captures: Array<{ node: Node; name: string }>
): SkeletonEntry[] {
  const byOuter = new Map<number, SkeletonEntry>();
  for (const { node, name } of captures) {
    if (!name.startsWith("definition.")) continue;
    const kind = name.slice("definition.".length);
    const outer = outermostWrapper(node);
    const known = byOuter.get(outer.id);
    if (!known || known.kind === "symbol") byOuter.set(outer.id, { node: outer, kind });
  }
  // A container the query leaves unnamed (Rust `impl`) still heads its members.
  for (const entry of [...byOuter.values()]) {
    for (let up = entry.node.parent; up && up.id !== root.id; up = up.parent) {
      const outer = outermostWrapper(up);
      if (byOuter.has(outer.id)) break;
      const inner = declarationOf(outer);
      if (CONTAINER_NODE.test(inner.type) && inner.childForFieldName("body")) {
        byOuter.set(outer.id, { node: outer, kind: "class" });
      }
    }
  }
  return [...byOuter.values()].sort(
    (a, b) => a.node.startIndex - b.node.startIndex || b.node.endIndex - a.node.endIndex
  );
}

function signatureLine(source: string, entry: SkeletonEntry): string {
  const inner = declarationOf(entry.node);
  const start = bodyStart(inner);
  const end = start !== null && start > entry.node.startIndex ? start : entry.node.endIndex;
  const clean = source.slice(entry.node.startIndex, end).replace(/\s+/g, " ").trim();
  let suffix = "";
  if (start !== null && CALLABLE_KINDS.has(entry.kind)) {
    suffix = source[start] === "{" ? " { ... }" : clean.endsWith(":") ? " ..." : "";
  }
  return truncate(clean, MAX_SIGNATURE_CHARS, "…") + suffix;
}

function renderTreeSkeleton(source: string, entries: SkeletonEntry[]): string[] {
  const lines: string[] = [];
  const open: Array<{ end: number; callable: boolean }> = [];
  for (const entry of entries) {
    while (open.length > 0 && open[open.length - 1]!.end <= entry.node.startIndex) open.pop();
    // Functions declared inside another function body are implementation, not API.
    const inCallable = open.some((frame) => frame.callable);
    open.push({ end: entry.node.endIndex, callable: CALLABLE_KINDS.has(entry.kind) });
    if (inCallable) continue;
    lines.push(`${" ".repeat((open.length - 1) * INDENT_WIDTH)}${signatureLine(source, entry)}`);
  }
  return lines;
}

async function extractTreeSkeleton(content: string, filePath: string): Promise<string | null> {
  if (content.length > MAX_PARSE_CHARS) return null;
  const ext = path.extname(filePath).toLowerCase().slice(1);
  const { parser, query } = (await loadRequiredLanguageParsers([filePath]))[ext] ?? {};
  if (!parser || !query) return null;
  let tree: ReturnType<typeof parser.parse> = null;
  try {
    tree = parser.parse(content);
    if (!tree?.rootNode) return null;
    const entries = collectEntries(tree.rootNode, query.captures(tree.rootNode));
    const lines = renderTreeSkeleton(content, entries);
    return lines.length > 0 ? lines.join("\n") : null;
  } catch (error) {
    noteSuppressedError("file-skeleton.extractTreeSkeleton", error, "probe");
    return null;
  } finally {
    tree?.delete();
  }
}

/**
 * Signatures without bodies, in file order, nesting shown by indentation. Files
 * of a language `symbols/` parses come from the tree (tolerant of syntax
 * errors); anything else, or a tree with no definitions, falls to the regex scan.
 */
export async function extractFileSkeleton(content: string, filePath: string): Promise<string> {
  const fromTree = await extractTreeSkeleton(content, filePath).catch((error: unknown) => {
    noteSuppressedError("file-skeleton.extractFileSkeleton", error, "best-effort");
    return null;
  });
  return fromTree ?? extractRegexSkeleton(content);
}

export function extractSymbolRange(
  content: string,
  symbolName: string
): { startIndex: number; endIndex: number; startLine: number; nameText: string } | null {
  const lines = content.split(/\r?\n/);
  const found = locateSymbolLines(lines, symbolName);
  if (!found) return null;
  // Offsets come from the real line terminators: a block joined with "\n" is not a substring of CRLF text.
  let startIndex = 0;
  for (let i = 0; i < found.start; i++) {
    startIndex += lines[i]!.length;
    startIndex += content.startsWith("\r\n", startIndex) ? 2 : 1;
  }
  let endIndex = startIndex;
  for (let i = found.start; i <= found.end; i++) {
    endIndex += lines[i]!.length;
    if (i < found.end) endIndex += content.startsWith("\r\n", endIndex) ? 2 : 1;
  }
  return { startIndex, endIndex, startLine: found.start, nameText: symbolName };
}

export function extractSymbolBlock(content: string, symbolName: string): string | null {
  const lines = content.split(/\r?\n/);
  const found = locateSymbolLines(lines, symbolName);
  return found ? lines.slice(found.start, found.end + 1).join("\n") : null;
}

/** Inclusive line span of the first definition of `symbolName`. */
function locateSymbolLines(
  lines: readonly string[],
  symbolName: string
): { start: number; end: number } | null {
  const escaped = escapeRegExp(symbolName);
  const patterns = [
    new RegExp(`^\\s*(?:export\\s+)?(?:async\\s+)?function\\s+${escaped}\\b`),
    new RegExp(`^\\s*(?:export\\s+)?class\\s+${escaped}\\b`),
    new RegExp(`^\\s*(?:export\\s+)?struct\\s+${escaped}\\b`),
    new RegExp(`^\\s*(?:export\\s+)?(?:interface|type|enum|protocol)\\s+${escaped}\\b`),
    new RegExp(`^\\s*(?:export\\s+)?(?:const|let|var)\\s+${escaped}\\b`),
    new RegExp(`^\\s*def\\s+${escaped}\\s*\\(`),
    new RegExp(`^\\s*class\\s+${escaped}\\b`),
    new RegExp(`^\\s*func\\s+(?:\\([^)]*\\)\\s*)?${escaped}\\b`),
    new RegExp(`^\\s*(?:pub\\s+)?(?:async\\s+)?fn\\s+${escaped}\\b`)
  ];

  let startIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (patterns.some((re) => re.test(lines[i]!))) {
      startIdx = i;
      break;
    }
  }
  if (startIdx === -1) return null;

  let braceDepth = 0;
  let started = false;
  let end = startIdx;

  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i]!;
    end = i;
    const opens = (line.match(/{/g) ?? []).length;
    const closes = (line.match(/}/g) ?? []).length;
    if (opens > 0 || closes > 0) started = true;
    braceDepth += opens - closes;
    if (started && braceDepth <= 0) break;
    if (!started && i > startIdx && line.trim() === "") break;
    if (!started && /;\s*$/.test(line.trim())) break;
  }

  return { start: startIdx, end };
}
