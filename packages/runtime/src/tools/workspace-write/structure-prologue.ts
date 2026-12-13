/**
 * Prologue placement: imports, package declarations, doctypes and the like
 * belong at the head of a file, so one appearing after body code (or in an
 * appended chunk) is reported.
 */

import * as path from "node:path";
import { findDocumentRootErrors } from "../html-markup-policy.js";
import { STYLE_RE, TS_JS_RE, hasDashComments, hasHashComments } from "./structure-file-kinds.js";

export interface ProloguePattern {
  regex: RegExp;
  description: string;
  columnZeroOnly?: boolean;
}

function netBraceDelta(line: string): number {
  let delta = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let escaped = false;
  for (const ch of line) {
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\" && (inSingle || inDouble || inTemplate)) {
      escaped = true;
      continue;
    }
    if (!inDouble && !inTemplate && ch === "'") {
      inSingle = !inSingle;
      continue;
    }
    if (!inSingle && !inTemplate && ch === '"') {
      inDouble = !inDouble;
      continue;
    }
    if (!inSingle && !inDouble && ch === "`") {
      inTemplate = !inTemplate;
      continue;
    }
    if (inSingle || inDouble || inTemplate) continue;
    if (ch === "{") delta += 1;
    else if (ch === "}") delta -= 1;
  }
  return delta;
}

/**
 * Strip comments (and ignore string interiors) on one line while tracking an
 * open `/*` block across lines. Shared by placement + append prologue scans.
 */
function stripLineComments(
  relativePath: string,
  trimmed: string,
  inBlockComment: boolean
): { code: string; inBlockComment: boolean } {
  const hashComments = hasHashComments(relativePath);
  const dashComments = hasDashComments(relativePath);
  let block = inBlockComment;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let escaped = false;
  let code = "";
  let i = 0;
  while (i < trimmed.length) {
    const ch = trimmed[i] ?? "";
    const next = trimmed[i + 1] ?? "";
    if (block) {
      if (ch === "*" && next === "/") {
        block = false;
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }
    if (escaped) {
      code += ch;
      escaped = false;
      i += 1;
      continue;
    }
    if ((inSingle || inDouble || inTemplate) && ch === "\\") {
      code += ch;
      escaped = true;
      i += 1;
      continue;
    }
    if (!inDouble && !inTemplate && ch === "'") {
      inSingle = !inSingle;
      code += ch;
      i += 1;
      continue;
    }
    if (!inSingle && !inTemplate && ch === '"') {
      inDouble = !inDouble;
      code += ch;
      i += 1;
      continue;
    }
    if (!inSingle && !inDouble && ch === "`") {
      inTemplate = !inTemplate;
      code += ch;
      i += 1;
      continue;
    }
    if (inSingle || inDouble || inTemplate) {
      code += ch;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      block = true;
      i += 2;
      continue;
    }
    if (ch === "/" && next === "/") {
      break;
    }
    if (hashComments && ch === "#") {
      break;
    }
    if (dashComments && ch === "-" && next === "-") {
      break;
    }
    code += ch;
    i += 1;
  }
  return { code: code.trim(), inBlockComment: block };
}

/**
 * One issue per kind: the same description repeating on many lines is one
 * defect class, reported with its count and first line.
 */
function collapseRepeats(
  hits: ReadonlyArray<{ line: number; description: string }>,
  render: (description: string, line: number) => string
): string[] {
  const groups = new Map<string, number[]>();
  for (const hit of hits)
    groups.set(hit.description, [...(groups.get(hit.description) ?? []), hit.line]);
  return [...groups].map(([description, lines]) => {
    const first = lines[0] ?? 0;
    const text = render(description, first);
    return lines.length > 1 ? `${text} (${lines.length} lines, first at line ${first})` : text;
  });
}

export function findAppendStructureErrors(relativePath: string, content: string): string[] {
  const hits: Array<{ line: number; description: string }> = [];
  const patterns = appendProloguePatterns(relativePath);
  if (patterns.length === 0) return [];

  const lines = content.split(/\r?\n/);
  let inBlockComment = false;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? "";
    const trimmed = line.trim();
    if (!trimmed && !inBlockComment) {
      continue;
    }
    const stripped = stripLineComments(relativePath, trimmed, inBlockComment);
    inBlockComment = stripped.inBlockComment;
    const code = stripped.code;
    if (!code) continue;
    for (const pattern of patterns) {
      if (pattern.columnZeroOnly && line !== trimmed) continue;
      if (pattern.regex.test(code)) {
        hits.push({ line: index + 1, description: pattern.description });
      }
    }
  }
  return collapseRepeats(
    hits,
    (description, line) =>
      `Append line ${line} starts ${description} — move prologue to the file head with workspace_replace.`
  );
}

export function findPlacementErrors(relativePath: string, content: string): string[] {
  const errors = findDocumentRootErrors(relativePath, content);
  const patterns = placementProloguePatterns(relativePath);
  if (patterns.length === 0) return errors;
  const hits: Array<{ line: number; description: string }> = [];

  const lines = content.split(/\r?\n/);
  let seenBodyCode = false;
  // Multi-line `import { … } from` / re-export continuations must not count as
  // body — otherwise the next `import` is falsely rejected.
  let prologueGroupDepth = 0;
  let inBlockComment = false;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? "";
    const trimmed = line.trim();
    if (!trimmed && !inBlockComment) {
      continue;
    }
    const stripped = stripLineComments(relativePath, trimmed, inBlockComment);
    inBlockComment = stripped.inBlockComment;
    const code = stripped.code;
    if (!code) {
      continue;
    }
    if (prologueGroupDepth > 0) {
      prologueGroupDepth = Math.max(0, prologueGroupDepth + netBraceDelta(code));
      continue;
    }
    // `"use strict";` is a directive, not a statement: counting it as body
    // code would flag every later import as "appears after body code".
    // Comment-only lines are already emptied by the strip, and leading
    // block-comment prologues are tracked by inBlockComment above.
    if (TS_JS_RE.test(relativePath) && /^["']use\s+strict["'];?$/.test(code)) {
      continue;
    }
    // A bodiless `@layer a, b;` statement may precede `@import` (CSS Cascade 5).
    if (STYLE_RE.test(relativePath) && /^@layer\b[^{}]*;$/i.test(code)) continue;
    const matchedPattern = patterns.find((pattern) => {
      if (pattern.columnZeroOnly && line !== trimmed) return false;
      return pattern.regex.test(code);
    });
    if (matchedPattern) {
      if (seenBodyCode) {
        hits.push({ line: index + 1, description: matchedPattern.description });
      }
      prologueGroupDepth = Math.max(0, netBraceDelta(code));
      continue;
    }
    seenBodyCode = true;
  }
  return [
    ...errors,
    ...collapseRepeats(
      hits,
      (description, line) => `Line ${line}: ${description} appears after body code.`
    )
  ];
}

function appendProloguePatterns(relativePath: string): ProloguePattern[] {
  const ext = path.extname(relativePath).toLowerCase();
  const base = path.basename(relativePath).toLowerCase();

  if (TS_JS_RE.test(relativePath)) {
    return [
      {
        regex: /^["']use\s+(?:client|server)["'];?$/,
        description: "a new module directive"
      },
      {
        regex: /^import\s+(?:type\s+)?(?:[\w*{]|["'])/,
        description: "a new import declaration"
      },
      {
        regex: /^export\s+(?:type\s+)?(?:[\w*{].*\s+from\s+["']|\*\s+from\s+["'])/,
        description: "a new re-export declaration"
      }
    ];
  }

  if (ext === ".py" || ext === ".pyw") {
    return [
      { regex: /^#!/, description: "a shebang", columnZeroOnly: true },
      {
        regex: /^#.*coding[:=]\s*[-\w.]+/,
        description: "a source encoding directive",
        columnZeroOnly: true
      },
      {
        regex: /^(?:from\s+[\w.]+\s+import|import\s+[\w.])/,
        description: "a new top-level import",
        columnZeroOnly: true
      }
    ];
  }

  if (ext === ".rb") {
    return [
      { regex: /^#!/, description: "a shebang", columnZeroOnly: true },
      {
        regex: /^(?:require(?:_relative)?|gem)\s+["']/,
        description: "a new top-level require",
        columnZeroOnly: true
      }
    ];
  }

  if (ext === ".php") {
    return [
      { regex: /^<\?php\b/, description: "a PHP opening prologue" },
      { regex: /^namespace\s+[\w\\]+/, description: "a namespace declaration" },
      { regex: /^use\s+[\w\\{]/, description: "a namespace import" }
    ];
  }

  if (ext === ".go") {
    return [
      { regex: /^package\s+\w+/, description: "a package declaration" },
      { regex: /^import\s*(?:\(|"|\w)/, description: "a new import block" }
    ];
  }

  if ([".java", ".kt", ".kts", ".scala"].includes(ext)) {
    return [
      { regex: /^package\s+[\w.]+/, description: "a package declaration" },
      { regex: /^import\s+[\w.*]+/, description: "a new import declaration" }
    ];
  }

  if (ext === ".swift") {
    return [{ regex: /^import\s+[A-Za-z_]\w*/, description: "a new import declaration" }];
  }

  if ([".c", ".cc", ".cpp", ".cxx", ".m", ".mm", ".h", ".hh", ".hpp"].includes(ext)) {
    return [
      { regex: /^#\s*(?:include|import)\b/, description: "a new include/import directive" },
      { regex: /^#\s*pragma\s+once\b/, description: "a pragma-once directive" }
    ];
  }

  if (ext === ".cs") {
    return [
      { regex: /^using\s+[\w.]+/, description: "a new using declaration" },
      { regex: /^namespace\s+[\w.]+/, description: "a namespace declaration" }
    ];
  }

  if ([".css", ".scss", ".sass", ".less"].includes(ext)) {
    return [
      { regex: /^@charset\b/, description: "a charset directive" },
      { regex: /^@import\b/, description: "an import directive" },
      { regex: /^@namespace\b/, description: "a namespace directive" }
    ];
  }

  if ([".html", ".htm", ".xhtml"].includes(ext)) {
    return [
      { regex: /^<!doctype\b/i, description: "a document doctype" },
      { regex: /^<html\b/i, description: "a document root" },
      { regex: /^<head\b/i, description: "a head section" },
      { regex: /^<body\b/i, description: "a body section" }
    ];
  }

  if (ext === ".svg") {
    return [
      { regex: /^<\?xml\b/i, description: "an XML declaration" },
      { regex: /^<svg\b/i, description: "an SVG document root" }
    ];
  }

  if ([".sh", ".bash", ".zsh", ".fish"].includes(ext) || base === "dockerfile") {
    return [{ regex: /^#!/, description: "a shebang", columnZeroOnly: true }];
  }

  if (ext === ".yaml" || ext === ".yml") {
    return [{ regex: /^---\s*$/, description: "a YAML document marker", columnZeroOnly: true }];
  }

  return [];
}

function placementProloguePatterns(relativePath: string): ProloguePattern[] {
  const ext = path.extname(relativePath).toLowerCase();
  // ES module imports and re-exports are hoisted: after body code they are valid, so only
  // the position-sensitive directive is checked.
  if (TS_JS_RE.test(relativePath)) {
    return appendProloguePatterns(relativePath).filter((pattern) =>
      pattern.description.includes("directive")
    );
  }
  if (
    ext === ".php" ||
    ext === ".go" ||
    [".java", ".kt", ".kts", ".scala", ".swift"].includes(ext) ||
    STYLE_RE.test(relativePath)
  ) {
    return appendProloguePatterns(relativePath);
  }
  return [];
}
