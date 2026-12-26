import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { BROAD_CODE_FILE_RE, findAuthoredFiles } from "../../workspace/workspace-scan-utils.js";
import { stripComments } from "../../utils/source-lexer.js";
import type {
  ContractBinding,
  ContractBindingKind,
  ContractShape,
  ContractSignature,
  ContractSymbol,
  ContractSymbolKind,
  ProjectContracts
} from "./types.js";
import { extractShapes } from "./shape-extractor.js";
import { extractSignatures } from "./signature-extractor.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

const MAX_FILE_SIZE = 900_000; // @provenance cap
const MAX_SCAN_FILES = 160; // @provenance cap
const CONTRACT_FILE_RE = /\.(?:[cm]?[jt]sx?|svelte|vue|py|rs|go|swift|rb|css|scss|html?)$/i;
const WEB_CONTRACT_FILE_RE = /\.(?:html?|css|scss|sass|less|[cm]?[jt]sx?|vue|svelte|astro)$/i;

export const COMMON_SYMBOLS = new Set([
  "App",
  "Props",
  "State",
  "Config",
  "Options",
  "Result",
  "Response",
  "Request",
  "Data",
  "Item",
  "Model",
  "View",
  "Error",
  "Page",
  "Layout",
  "Handler",
  "main",
  "init",
  "render",
  "update"
]);

function lineForIndex(content: string, index: number): number {
  return content.slice(0, index).split(/\r?\n/).length;
}

function pushSymbol(
  out: ContractSymbol[],
  content: string,
  relPath: string,
  match: RegExpMatchArray,
  kind: ContractSymbolKind,
  nameIndex = 1,
  exported = false
): void {
  const name = match[nameIndex]?.trim();
  if (!name || COMMON_SYMBOLS.has(name)) return;
  if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) return;
  const isComponent =
    kind === "function" && /^[A-Z]/.test(name) && /\.(?:tsx|jsx|vue|svelte)$/i.test(relPath);
  out.push({
    name,
    kind: isComponent ? "component" : kind,
    path: relPath,
    line: lineForIndex(content, match.index ?? 0),
    exported
  });
}

function pushBinding(
  out: ContractBinding[],
  content: string,
  relPath: string,
  match: RegExpMatchArray,
  kind: ContractBindingKind,
  keyIndex = 1
): void {
  const key = match[keyIndex]?.trim();
  if (!key || key.length < 2) return;
  out.push({ key, kind, path: relPath, line: lineForIndex(content, match.index ?? 0) });
}

function extractSymbols(relPath: string, content: string): ContractSymbol[] {
  const stripped = stripComments(content, relPath);
  const symbols: ContractSymbol[] = [];

  for (const match of stripped.matchAll(
    /\b(export\s+)?(?:async\s+)?(function|class|interface|type|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g
  )) {
    pushSymbol(
      symbols,
      stripped,
      relPath,
      match,
      match[2] as ContractSymbolKind,
      3,
      Boolean(match[1])
    );
  }
  for (const match of stripped.matchAll(
    /\b(export\s+)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g
  )) {
    pushSymbol(symbols, stripped, relPath, match, "const", 2, Boolean(match[1]));
  }
  for (const match of stripped.matchAll(/\bexport\s*\{([^}]+)\}/g)) {
    const list = match[1] ?? "";
    for (const part of list.split(",")) {
      const target = part
        .trim()
        .replace(/^type\s+/i, "")
        .split(/\s+as\s+/i)
        .pop()
        ?.trim();
      if (target) {
        pushSymbol(symbols, stripped, relPath, { ...match, 1: target }, "module", 1, true);
      }
    }
  }

  for (const match of stripped.matchAll(
    /\b(?:export\s+)?(?:struct|class|enum|protocol)\s+([A-Za-z_][A-Za-z0-9_]*)/g
  )) {
    const kind = match[0].includes("struct")
      ? "struct"
      : match[0].includes("protocol")
        ? "protocol"
        : "class";
    pushSymbol(symbols, stripped, relPath, match, kind);
  }
  for (const match of stripped.matchAll(/\b(?:def|class)\s+([A-Za-z_][A-Za-z0-9_]*)/g)) {
    pushSymbol(
      symbols,
      stripped,
      relPath,
      match,
      match[0].trim().startsWith("class") ? "class" : "function"
    );
  }
  for (const match of stripped.matchAll(
    /\b(?:pub\s+)?(?:async\s+)?(?:fn|struct|enum|trait)\s+([A-Za-z_][A-Za-z0-9_]*)/g
  )) {
    const kind = match[0].includes("struct")
      ? "struct"
      : match[0].includes("enum")
        ? "enum"
        : "function";
    pushSymbol(symbols, stripped, relPath, match, kind, 1, /\bpub\b/.test(match[0]));
  }
  for (const match of stripped.matchAll(/\b(?:func|type)\s+([A-Za-z_][A-Za-z0-9_]*)/g)) {
    pushSymbol(
      symbols,
      stripped,
      relPath,
      match,
      match[0].trim().startsWith("type") ? "type" : "function"
    );
  }

  return symbols;
}

function extractBindings(relPath: string, content: string): ContractBinding[] {
  const stripped = stripComments(content, relPath);
  const bindings: ContractBinding[] = [];
  for (const match of stripped.matchAll(
    /\b(?:localStorage|sessionStorage)\.(?:getItem|setItem|removeItem)\(\s*["']([^"']+)["']/g
  )) {
    pushBinding(bindings, stripped, relPath, match, "storage");
  }
  for (const match of stripped.matchAll(
    /\b(?:process\.env|import\.meta\.env)\.([A-Z][A-Z0-9_]+)/g
  )) {
    pushBinding(bindings, stripped, relPath, match, "env");
  }
  for (const match of stripped.matchAll(
    /\b(?:addEventListener|dispatchEvent)\(\s*["']([^"']+)["']/g
  )) {
    pushBinding(bindings, stripped, relPath, match, "event");
  }
  for (const match of stripped.matchAll(/\bclassName\s*=\s*["']([^"']+)["']/g)) {
    for (const cls of (match[1] ?? "").split(/\s+/).filter(Boolean).slice(0, 8)) {
      pushBinding(bindings, stripped, relPath, { ...match, 1: cls }, "css");
    }
  }
  return bindings;
}

function uniqueSymbols(symbols: ContractSymbol[]): ContractSymbol[] {
  const seen = new Set<string>();
  return symbols.filter((symbol) => {
    const key = `${symbol.name}\0${symbol.kind}\0${symbol.path}\0${symbol.line}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function scanProjectContracts(workspaceRoot: string): Promise<ProjectContracts> {
  const { paths: relPaths } = await findAuthoredFiles({
    workspaceRoot,
    limit: MAX_SCAN_FILES,
    filePattern: CONTRACT_FILE_RE
  });
  const symbols: ContractSymbol[] = [];
  const bindings: ContractBinding[] = [];
  const shapes: ContractShape[] = [];
  const signatures: ContractSignature[] = [];

  for (const relPath of relPaths.filter(
    (p) => BROAD_CODE_FILE_RE.test(p) || WEB_CONTRACT_FILE_RE.test(p)
  )) {
    try {
      const abs = path.join(workspaceRoot, relPath);
      const s = await stat(abs);
      if (!s.isFile() || s.size > MAX_FILE_SIZE) continue;
      const content = await readFile(abs, "utf8");
      symbols.push(...extractSymbols(relPath, content));
      bindings.push(...extractBindings(relPath, content));
      shapes.push(...extractShapes(relPath, content));
      signatures.push(...extractSignatures(relPath, content));
    } catch (error) {
      // skip unreadable files
      noteSuppressedError("scanner.scanProjectContracts", error, "probe");
    }
  }

  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    symbols: uniqueSymbols(symbols).sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line),
    bindings: bindings.sort((a, b) => a.kind.localeCompare(b.kind) || a.key.localeCompare(b.key)),
    shapes: shapes.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line),
    signatures: signatures.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line)
  };
}
