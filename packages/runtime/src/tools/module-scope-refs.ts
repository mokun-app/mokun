/**
 * Lightweight ES-module scope check: flags identifiers used at module scope
 * that are neither imported nor declared in the file.
 */

import { lexSource, maskSource } from "./source-lexer.js";

const JS_BUILTINS = new Set([
  "Array",
  "ArrayBuffer",
  "Boolean",
  "DataView",
  "Date",
  "Error",
  "EvalError",
  "Float32Array",
  "Float64Array",
  "Function",
  "Infinity",
  "Int16Array",
  "Int32Array",
  "Int8Array",
  "JSON",
  "Map",
  "Math",
  "NaN",
  "Number",
  "Object",
  "Promise",
  "Proxy",
  "RangeError",
  "ReferenceError",
  "Reflect",
  "RegExp",
  "Set",
  "String",
  "Symbol",
  "SyntaxError",
  "TypeError",
  "URIError",
  "Uint16Array",
  "Uint32Array",
  "Uint8Array",
  "Uint8ClampedArray",
  "WeakMap",
  "WeakSet",
  "undefined",
  "null",
  "true",
  "false"
]);

const BROWSER_GLOBALS = new Set([
  "window",
  "document",
  "navigator",
  "console",
  "location",
  "history",
  "localStorage",
  "sessionStorage",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
  "fetch",
  "Headers",
  "Request",
  "Response",
  "URL",
  "URLSearchParams",
  "FormData",
  "Blob",
  "File",
  "FileReader",
  "Image",
  "Audio",
  "HTMLElement",
  "HTMLCanvasElement",
  "CanvasRenderingContext2D",
  "Event",
  "KeyboardEvent",
  "MouseEvent",
  "CustomEvent",
  "performance",
  "crypto",
  "structuredClone",
  "queueMicrotask",
  "atob",
  "btoa",
  "MediaRecorder",
  "MediaStream",
  "AudioContext",
  "webkitAudioContext"
]);

export interface ModuleScopeRefFinding {
  identifier: string;
  line: number;
  message: string;
}

/**
 * Comments and string bodies blanked, so CapWords inside HTML template
 * literals are not mistaken for identifiers (a `${…}` substitution is code and
 * stays visible).
 */
export function stripCommentsAndStrings(content: string): string {
  return maskSource(content, lexSource(content, "module.js"), { comments: true, strings: true });
}

function collectImportBindings(content: string): Set<string> {
  const bindings = new Set<string>();
  const stripped = stripCommentsAndStrings(content);

  for (const match of stripped.matchAll(
    /import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+["'][^"']*["']/g
  )) {
    for (const part of (match[1] ?? "").split(",")) {
      const name = part
        .trim()
        .split(/\s+as\s+/i)
        .pop()
        ?.trim();
      if (name && /^[A-Za-z_$][\w$]*$/.test(name)) bindings.add(name);
    }
  }

  for (const match of stripped.matchAll(
    /import\s+(?:type\s+)?([A-Za-z_$][\w$]*)\s*,?\s*\{([^}]*)\}\s+from\s+["'][^"']*["']/g
  )) {
    const defaultName = match[1];
    if (defaultName && defaultName !== "type") bindings.add(defaultName);
    for (const part of (match[2] ?? "").split(",")) {
      const name = part
        .trim()
        .split(/\s+as\s+/i)
        .pop()
        ?.trim();
      if (name && /^[A-Za-z_$][\w$]*$/.test(name)) bindings.add(name);
    }
  }

  for (const match of stripped.matchAll(
    /import\s+(?:type\s+)?([A-Za-z_$][\w$]*)\s+from\s+["'][^"']*["']/g
  )) {
    const name = match[1];
    if (name && name !== "type") bindings.add(name);
  }

  for (const match of stripped.matchAll(
    /import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+["'][^"']*["']/g
  )) {
    const name = match[1];
    if (name) bindings.add(name);
  }

  return bindings;
}

function collectTopLevelDeclarations(content: string): Set<string> {
  const declarations = new Set<string>();
  const stripped = stripCommentsAndStrings(content);

  for (const match of stripped.matchAll(
    /\b(?:export\s+)?(?:async\s+)?(?:function|class)\s+([A-Za-z_$][\w$]*)/g
  )) {
    const name = match[1];
    if (name) declarations.add(name);
  }

  for (const match of stripped.matchAll(
    /\b(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g
  )) {
    const name = match[1];
    if (name) declarations.add(name);
  }

  for (const match of stripped.matchAll(/\bexport\s*\{([^}]+)\}/g)) {
    for (const part of (match[1] ?? "").split(",")) {
      const name = part
        .trim()
        .split(/\s+as\s+/i)
        .pop()
        ?.trim();
      if (name && /^[A-Za-z_$][\w$]*$/.test(name)) declarations.add(name);
    }
  }

  return declarations;
}

function lineNumberAt(content: string, index: number): number {
  return content.slice(0, index).split("\n").length;
}

/** Find module-scope identifiers that look undefined (missing import/declaration). */
export function findModuleScopeUndefinedRefs(
  content: string,
  relPath: string
): ModuleScopeRefFinding[] {
  if (!/\.m?js$/i.test(relPath)) return [];
  const strippedGate = stripCommentsAndStrings(content);
  if (!/\bimport\b|\bexport\b/.test(strippedGate)) return [];

  const scope = new Set([
    ...collectImportBindings(content),
    ...collectTopLevelDeclarations(content),
    ...JS_BUILTINS,
    ...BROWSER_GLOBALS
  ]);

  const findings: ModuleScopeRefFinding[] = [];
  const seen = new Set<string>();
  const stripped = stripCommentsAndStrings(content);

  // Module-level constant access: SHAPES[type], PIECE_COLORS.x — not `obj.SHAPES`.
  // An identifier immediately after `.` is a member, not a free binding.
  const refPatterns = [
    /(?<![.\w])([A-Z][A-Za-z0-9_]*)\s*\[/g,
    /(?<![.\w])([A-Z][A-Za-z0-9_]*)\s*\./g,
    /(?<![.\w])([A-Z][A-Za-z0-9_]*)\s*\(/g
  ];

  for (const pattern of refPatterns) {
    for (const match of stripped.matchAll(pattern)) {
      const ident = match[1];
      if (!ident || scope.has(ident) || seen.has(ident)) continue;
      seen.add(ident);
      const index = match.index ?? 0;
      findings.push({
        identifier: ident,
        line: lineNumberAt(content, index),
        message: `\`${ident}\` is used but not imported or declared in this module`
      });
    }
  }

  return findings;
}
