import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import {
  BROAD_CODE_FILE_RE,
  findAuthoredFiles,
  normalizeRelPath
} from "../../tools/workspace/workspace-scan-utils.js";
import { stripComments } from "../../tools/source-lexer.js";
import type {
  ContractBinding,
  ContractBindingKind,
  ContractDriftFinding,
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

const COMMON_SYMBOLS = new Set([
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

function bigramDice(a: string, b: string): number {
  const left = a.toLowerCase().replace(/[^a-z0-9]/g, "");
  const right = b.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (left === right) return 1;
  if (left.length < 6 || right.length < 6) return 0;
  const counts = new Map<string, number>();
  for (let i = 0; i < left.length - 1; i++)
    counts.set(left.slice(i, i + 2), (counts.get(left.slice(i, i + 2)) ?? 0) + 1);
  let overlap = 0;
  for (let i = 0; i < right.length - 1; i++) {
    const gram = right.slice(i, i + 2);
    const count = counts.get(gram) ?? 0;
    if (count > 0) {
      overlap++;
      counts.set(gram, count - 1);
    }
  }
  return (2 * overlap) / (left.length + right.length - 2);
}

function shouldCompareSymbol(symbol: ContractSymbol): boolean {
  if (symbol.name.length < 7 || COMMON_SYMBOLS.has(symbol.name)) return false;
  if (/^[A-Z0-9_]+$/.test(symbol.name)) return false;
  return (
    symbol.exported ||
    /^[A-Z]/.test(symbol.name) ||
    /(?:State|Status|Store|Config|Props|Options|Manager|Service|Controller|Client|Model|View)$/i.test(
      symbol.name
    )
  );
}

export function detectContractDrift(
  current: ProjectContracts,
  previous?: ProjectContracts | null,
  changedPaths: string[] = []
): ContractDriftFinding[] {
  const changed = new Set(changedPaths.map((p) => normalizeRelPath(p)));
  const previousNames = new Map((previous?.symbols ?? []).map((s) => [`${s.path}\0${s.name}`, s]));
  const previousShapes = new Map((previous?.shapes ?? []).map((s) => [`${s.path}\0${s.name}`, s]));
  const previousSignatures = new Map(
    (previous?.signatures ?? []).map((s) => [`${s.path}\0${s.name}`, s])
  );
  const symbols = current.symbols.filter(shouldCompareSymbol);
  const findings: ContractDriftFinding[] = [];

  for (let i = 0; i < symbols.length; i++) {
    const a = symbols[i]!;
    for (const b of symbols.slice(i + 1)) {
      if (a.name === b.name || a.path === b.path) continue;
      if (changed.size > 0 && !changed.has(a.path) && !changed.has(b.path)) continue;
      const aWasKnown = previousNames.has(`${a.path}\0${a.name}`);
      const bWasKnown = previousNames.has(`${b.path}\0${b.name}`);
      if (changed.size > 0 && aWasKnown === bWasKnown) continue;
      const similarity = bigramDice(a.name, b.name);
      if (similarity < 0.8) continue;
      const canonical = aWasKnown || !bWasKnown ? a : b;
      const candidate = canonical === a ? b : a;
      // Naming drift is advisory below 0.95: `options` vs `do_OPTIONS` and
      // `selectOptions` vs `setSelectOptions` are unrelated names that share
      // a stem — treating the warning band as a Done wall burned two rename
      // rounds on false positives. Only the near-identical
      // band stays an error.
      findings.push({
        severity: similarity >= 0.95 ? "error" : "warning",
        message: `Possible naming drift: \`${candidate.name}\` is very similar to canonical \`${canonical.name}\`. Reuse/rename the existing contract unless this is intentional.`,
        canonical: canonical.name,
        candidate: candidate.name,
        canonicalPath: canonical.path,
        candidatePath: candidate.path,
        similarity: Number(similarity.toFixed(3))
      });
    }
  }

  for (const shape of current.shapes) {
    if (changed.size > 0 && !changed.has(shape.path)) continue;
    const previousShape = previousShapes.get(`${shape.path}\0${shape.name}`);
    if (!previousShape) continue;
    const removed = previousShape.properties.filter((prop) => !shape.properties.includes(prop));
    const added = shape.properties.filter((prop) => !previousShape.properties.includes(prop));
    if (removed.length > 0 && added.length > 0) {
      findings.push({
        severity: "warning",
        message: `Possible shape drift in \`${shape.name}\`: previous props ${removed.map((p) => `\`${p}\``).join(", ")} changed to ${added.map((p) => `\`${p}\``).join(", ")}. Preserve existing prop names or update every caller.`,
        canonical: `${shape.name}.${removed[0]}`,
        candidate: `${shape.name}.${added[0]}`,
        canonicalPath: shape.path,
        candidatePath: shape.path,
        similarity: 0.85
      });
    }
  }

  for (const signature of current.signatures) {
    if (changed.size > 0 && !changed.has(signature.path)) continue;
    const previousSignature = previousSignatures.get(`${signature.path}\0${signature.name}`);
    if (!previousSignature) continue;
    const removed = previousSignature.parameters.filter(
      (param) => !signature.parameters.includes(param)
    );
    const added = signature.parameters.filter(
      (param) => !previousSignature.parameters.includes(param)
    );
    if (removed.length > 0 && added.length > 0) {
      findings.push({
        severity: "warning",
        message: `Possible signature drift in \`${signature.name}\`: previous parameters ${removed.map((p) => `\`${p}\``).join(", ")} changed to ${added.map((p) => `\`${p}\``).join(", ")}. Keep API parameter names stable or update every caller.`,
        canonical: `${signature.name}(${removed[0]})`,
        candidate: `${signature.name}(${added[0]})`,
        canonicalPath: signature.path,
        candidatePath: signature.path,
        similarity: 0.84
      });
    }
  }

  for (const candidate of current.shapes) {
    if (changed.size > 0 && !changed.has(candidate.path)) continue;
    for (const canonical of previous?.shapes ?? []) {
      if (canonical.path === candidate.path && canonical.name === candidate.name) continue;
      const nameSimilarity = bigramDice(canonical.name, candidate.name);
      if (nameSimilarity < 0.78) continue;
      const canonicalProps = new Set(canonical.properties);
      const overlap = candidate.properties.filter((prop) => canonicalProps.has(prop)).length;
      if (overlap < 2) continue;
      findings.push({
        severity: "error",
        message: `Possible props/API shape drift: \`${candidate.name}\` overlaps canonical \`${canonical.name}\`. Reuse the existing shape or keep prop names identical across callers.`,
        canonical: canonical.name,
        candidate: candidate.name,
        canonicalPath: canonical.path,
        candidatePath: candidate.path,
        similarity: Number(nameSimilarity.toFixed(3))
      });
    }
  }

  return findings
    .sort((a, b) => b.similarity - a.similarity || a.candidate.localeCompare(b.candidate))
    .slice(0, 12);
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
