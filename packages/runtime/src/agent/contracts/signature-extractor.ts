import { stripComments } from "../../utils/source-lexer.js";
import type { ContractSignature } from "./types.js";

const IMPLICIT_PARAMS = new Set(["self", "this", "_"]);

function lineForIndex(content: string, index: number): number {
  return content.slice(0, index).split(/\r?\n/).length;
}

function cleanParam(raw: string): string | null {
  const withoutDefault = raw.split("=")[0]?.trim() ?? "";
  const withoutLabel = withoutDefault.replace(/^\w+\s+([A-Za-z_][A-Za-z0-9_]*)\s*:/, "$1:");
  const match = withoutLabel.match(
    /^\s*(?:mut\s+)?(?:\*|&)?([A-Za-z_$][A-Za-z0-9_$]*)\??\s*(?::|\s|$)/
  );
  const name = match?.[1];
  if (!name || IMPLICIT_PARAMS.has(name)) return null;
  return name;
}

function parseParams(raw: string): string[] {
  const params = raw
    .split(",")
    .map(cleanParam)
    .filter((param): param is string => Boolean(param));
  return [...new Set(params)];
}

function pushSignature(
  out: ContractSignature[],
  stripped: string,
  relPath: string,
  match: RegExpMatchArray,
  nameIndex: number,
  paramsIndex: number
): void {
  const name = match[nameIndex];
  if (!name) return;
  const parameters = parseParams(match[paramsIndex] ?? "");
  if (parameters.length === 0) return;
  out.push({ name, path: relPath, line: lineForIndex(stripped, match.index ?? 0), parameters });
}

export function extractSignatures(relPath: string, content: string): ContractSignature[] {
  const stripped = stripComments(content, relPath);
  const signatures: ContractSignature[] = [];

  for (const match of stripped.matchAll(
    /\b(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(([^)]*)\)/g
  )) {
    pushSignature(signatures, stripped, relPath, match, 1, 2);
  }
  for (const match of stripped.matchAll(
    /\b(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s*)?\(([^)]*)\)\s*=>/g
  )) {
    pushSignature(signatures, stripped, relPath, match, 1, 2);
  }
  for (const match of stripped.matchAll(/\bdef\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/g)) {
    pushSignature(signatures, stripped, relPath, match, 1, 2);
  }
  for (const match of stripped.matchAll(
    /\b(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/g
  )) {
    pushSignature(signatures, stripped, relPath, match, 1, 2);
  }
  for (const match of stripped.matchAll(/\bfunc\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/g)) {
    pushSignature(signatures, stripped, relPath, match, 1, 2);
  }
  return signatures;
}
