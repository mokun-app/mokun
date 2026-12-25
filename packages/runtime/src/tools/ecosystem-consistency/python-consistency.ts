import path from "node:path";
import type { EcosystemConsistencyFinding } from "./types.js";
import { ecosystemPathExists } from "./path-index.js";
import { lexSource, maskSource } from "../../utils/source-lexer.js";

/**
 * Capitalized names of `builtins` (CPython 3.13 `dir(builtins)`): only a capitalized
 * name followed by `(` or `[` is checked as a free reference, so this is the whole
 * builtin surface the check can meet — a partial list reports `LookupError` & co.
 */
const PY_BUILTINS = new Set([
  "ArithmeticError",
  "AssertionError",
  "AttributeError",
  "BaseException",
  "BaseExceptionGroup",
  "BlockingIOError",
  "BrokenPipeError",
  "BufferError",
  "BytesWarning",
  "ChildProcessError",
  "ConnectionAbortedError",
  "ConnectionError",
  "ConnectionRefusedError",
  "ConnectionResetError",
  "DeprecationWarning",
  "EOFError",
  "Ellipsis",
  "EncodingWarning",
  "EnvironmentError",
  "Exception",
  "ExceptionGroup",
  "False",
  "FileExistsError",
  "FileNotFoundError",
  "FloatingPointError",
  "FutureWarning",
  "GeneratorExit",
  "IOError",
  "ImportError",
  "ImportWarning",
  "IndentationError",
  "IndexError",
  "InterruptedError",
  "IsADirectoryError",
  "KeyError",
  "KeyboardInterrupt",
  "LookupError",
  "MemoryError",
  "ModuleNotFoundError",
  "NameError",
  "None",
  "NotADirectoryError",
  "NotImplemented",
  "NotImplementedError",
  "OSError",
  "OverflowError",
  "PendingDeprecationWarning",
  "PermissionError",
  "ProcessLookupError",
  "PythonFinalizationError",
  "RecursionError",
  "ReferenceError",
  "ResourceWarning",
  "RuntimeError",
  "RuntimeWarning",
  "StopAsyncIteration",
  "StopIteration",
  "SyntaxError",
  "SyntaxWarning",
  "SystemError",
  "SystemExit",
  "TabError",
  "TimeoutError",
  "True",
  "TypeError",
  "UnboundLocalError",
  "UnicodeDecodeError",
  "UnicodeEncodeError",
  "UnicodeError",
  "UnicodeTranslateError",
  "UnicodeWarning",
  "UserWarning",
  "ValueError",
  "Warning",
  "ZeroDivisionError"
]);

/** Comments and string bodies blanked in source order, so an apostrophe in a comment opens no string. */
function stripPythonCommentsAndStrings(content: string): string {
  return maskSource(content, lexSource(content, "module.py"), { comments: true, strings: true });
}

function collectPythonImports(content: string): Set<string> {
  const bindings = new Set<string>();
  const stripped = stripPythonCommentsAndStrings(content);
  // Python joins lines inside brackets and after a backslash, so a parenthesized
  // or continued name list is one logical import line.
  for (const match of stripped.matchAll(
    /^\s*from\s+[a-zA-Z0-9_.]+\s+import\s+(\([^)]*\)|(?:[^\n]*\\\n)*[^\n]*)/gm
  )) {
    const tail = (match[1] ?? "").replace(/^\(|\)$/g, "").replace(/\\\n/g, " ");
    for (const part of tail.split(",")) {
      const name = part
        .trim()
        .split(/\s+as\s+/i)
        .pop()
        ?.trim();
      if (name && name !== "*" && /^[A-Za-z_]\w*$/.test(name)) bindings.add(name);
    }
  }
  for (const match of stripped.matchAll(
    /^\s*import\s+([a-zA-Z0-9_.]+(?:\s+as\s+([A-Za-z_]\w*))?)/gm
  )) {
    const alias = match[2] ?? match[1]?.split(".").pop();
    if (alias && /^[A-Za-z_]\w*$/.test(alias)) bindings.add(alias);
  }
  return bindings;
}

function collectPythonDefinitions(content: string): Set<string> {
  const defs = new Set<string>();
  const stripped = stripPythonCommentsAndStrings(content);
  for (const match of stripped.matchAll(/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)/gm)) {
    if (match[1]) defs.add(match[1]);
  }
  for (const match of stripped.matchAll(/^\s*class\s+([A-Za-z_]\w*)/gm)) {
    if (match[1]) defs.add(match[1]);
  }
  for (const match of stripped.matchAll(/^\s*([A-Za-z_]\w*)\s*=/gm)) {
    if (match[1]) defs.add(match[1]);
  }
  return defs;
}

function resolveRelativeImportDir(importer: string, dotPrefix: string): string {
  let dir = path.posix.dirname(importer);
  const extraUp = Math.max(0, dotPrefix.length - 1);
  for (let i = 0; i < extraUp; i++) {
    dir = path.posix.dirname(dir);
  }
  return dir;
}

function isDottedAttribute(source: string, identIndex: number): boolean {
  let i = identIndex - 1;
  while (i >= 0 && (source[i] === " " || source[i] === "\t")) i -= 1;
  return i >= 0 && source[i] === ".";
}

function relativeImportTargets(importer: string, dotPrefix: string, moduleTail: string): string[] {
  const dir = resolveRelativeImportDir(importer, dotPrefix);
  const parts = moduleTail ? moduleTail.split(".").filter(Boolean) : [];
  const relBase = parts.length > 0 ? path.posix.join(dir, ...parts) : dir;
  return [`${relBase}.py`, path.posix.join(relBase, "__init__.py")];
}

/** Lightweight Python import / undefined-name checks for changed .py files. */
export function analyzePythonConsistency(
  relPath: string,
  content: string,
  existingPaths: Set<string>,
  workspaceRoot?: string
): EcosystemConsistencyFinding[] {
  if (!/\.py$/i.test(relPath)) return [];
  const findings: EcosystemConsistencyFinding[] = [];
  const stripped = stripPythonCommentsAndStrings(content);

  for (const match of stripped.matchAll(/^\s*from\s+(\.+)([a-zA-Z0-9_.]*)\s+import\s+/gm)) {
    const dotPrefix = match[1] ?? ".";
    const moduleTail = match[2] ?? "";
    const candidates = relativeImportTargets(relPath, dotPrefix, moduleTail);
    if (
      !candidates.some((candidate) => ecosystemPathExists(candidate, existingPaths, workspaceRoot))
    ) {
      findings.push({
        severity: "error",
        file: relPath,
        message: `Relative import target not found: from ${dotPrefix}${moduleTail} import …`
      });
    }
  }

  const scope = new Set([
    ...collectPythonImports(content),
    ...collectPythonDefinitions(content),
    ...PY_BUILTINS
  ]);

  const refPatterns = [/\b([A-Z][A-Za-z0-9_]*)\s*\[/g, /\b([A-Z][A-Za-z0-9_]*)\s*\(/g];
  const seen = new Set<string>();
  for (const pattern of refPatterns) {
    for (const match of stripped.matchAll(pattern)) {
      const ident = match[1];
      const at = match.index ?? 0;
      if (!ident || scope.has(ident) || seen.has(ident)) continue;
      // `ImageDraw.Draw(` is a call on a bound object, not a free name.
      if (isDottedAttribute(stripped, at)) continue;
      seen.add(ident);
      findings.push({
        severity: "error",
        file: relPath,
        message: `\`${ident}\` is used but not imported or defined in this module`
      });
    }
  }

  return findings;
}
