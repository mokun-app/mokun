import { stripComments } from "../../utils/source-lexer.js";
import type { ContractShape } from "./types.js";

function lineForIndex(content: string, index: number): number {
  return content.slice(0, index).split(/\r?\n/).length;
}

function unique(items: string[]): string[] {
  return [...new Set(items.filter(Boolean))];
}

function extractColonProperties(body: string): string[] {
  const props: string[] = [];
  for (const match of body.matchAll(
    /(?:^|[;,\n])\s*(?:pub\s+)?([A-Za-z_$][A-Za-z0-9_$]*)\??\s*:/g
  )) {
    if (match[1]) props.push(match[1]);
  }
  return unique(props);
}

function extractGoStructProperties(body: string): string[] {
  const props: string[] = [];
  for (const line of body.split(/\r?\n/)) {
    const match = line.trim().match(/^([A-Z][A-Za-z0-9_]*)\s+[A-Za-z_*[\]0-9.]+/);
    if (match?.[1]) props.push(match[1]);
  }
  return unique(props);
}

function extractSwiftProperties(body: string): string[] {
  const props: string[] = [];
  for (const match of body.matchAll(/\b(?:let|var)\s+([A-Za-z_][A-Za-z0-9_]*)\s*:/g)) {
    if (match[1]) props.push(match[1]);
  }
  return unique(props);
}

function extractPythonProperties(body: string): string[] {
  const props: string[] = [];
  for (const match of body.matchAll(/^\s{4,}([A-Za-z_][A-Za-z0-9_]*)\s*:/gm)) {
    if (match[1]) props.push(match[1]);
  }
  return unique(props);
}

function pushShape(
  shapes: ContractShape[],
  stripped: string,
  relPath: string,
  match: RegExpMatchArray,
  properties: string[]
): void {
  const name = match[1];
  if (!name || properties.length === 0) return;
  shapes.push({ name, path: relPath, line: lineForIndex(stripped, match.index ?? 0), properties });
}

export function extractShapes(relPath: string, content: string): ContractShape[] {
  const stripped = stripComments(content, relPath);
  const shapes: ContractShape[] = [];
  for (const match of stripped.matchAll(
    /\b(?:export\s+)?interface\s+([A-Za-z_$][A-Za-z0-9_$]*)[^{]*\{([\s\S]*?)\n?\}/g
  )) {
    pushShape(shapes, stripped, relPath, match, extractColonProperties(match[2] ?? ""));
  }
  for (const match of stripped.matchAll(
    /\b(?:export\s+)?type\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*\{([\s\S]*?)\n?\}/g
  )) {
    pushShape(shapes, stripped, relPath, match, extractColonProperties(match[2] ?? ""));
  }
  for (const match of stripped.matchAll(
    /\b(?:pub\s+)?struct\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{([\s\S]*?)\n?\}/g
  )) {
    pushShape(shapes, stripped, relPath, match, extractColonProperties(match[2] ?? ""));
  }
  for (const match of stripped.matchAll(
    /\btype\s+([A-Za-z_][A-Za-z0-9_]*)\s+struct\s*\{([\s\S]*?)\n?\}/g
  )) {
    pushShape(shapes, stripped, relPath, match, extractGoStructProperties(match[2] ?? ""));
  }
  for (const match of stripped.matchAll(
    /\b(?:struct|class)\s+([A-Za-z_][A-Za-z0-9_]*)[^{]*\{([\s\S]*?)\n?\}/g
  )) {
    pushShape(shapes, stripped, relPath, match, extractSwiftProperties(match[2] ?? ""));
  }
  for (const match of stripped.matchAll(
    /\bclass\s+([A-Za-z_][A-Za-z0-9_]*)[^\n]*:\s*\n([\s\S]*?)(?=\n\S|\n*$)/g
  )) {
    pushShape(shapes, stripped, relPath, match, extractPythonProperties(match[2] ?? ""));
  }
  return shapes;
}
