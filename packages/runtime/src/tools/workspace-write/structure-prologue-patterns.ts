/**
 * The lines that must stay at the top of a file, per language: what an append
 * may not add at the end.
 */

import path from "node:path";
import { TS_JS_RE } from "./structure-file-kinds.js";

export interface ProloguePattern {
  regex: RegExp;
  description: string;
  columnZeroOnly?: boolean;
}

const MODULE_SCRIPT_PROLOGUE: ProloguePattern[] = [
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

const PYTHON_PROLOGUE: ProloguePattern[] = [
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

const RUBY_PROLOGUE: ProloguePattern[] = [
  { regex: /^#!/, description: "a shebang", columnZeroOnly: true },
  {
    regex: /^(?:require(?:_relative)?|gem)\s+["']/,
    description: "a new top-level require",
    columnZeroOnly: true
  }
];

const PHP_PROLOGUE: ProloguePattern[] = [
  { regex: /^<\?php\b/, description: "a PHP opening prologue" },
  { regex: /^namespace\s+[\w\\]+/, description: "a namespace declaration" },
  { regex: /^use\s+[\w\\{]/, description: "a namespace import" }
];

const GO_PROLOGUE: ProloguePattern[] = [
  { regex: /^package\s+\w+/, description: "a package declaration" },
  { regex: /^import\s*(?:\(|"|\w)/, description: "a new import block" }
];

const JVM_PROLOGUE: ProloguePattern[] = [
  { regex: /^package\s+[\w.]+/, description: "a package declaration" },
  { regex: /^import\s+[\w.*]+/, description: "a new import declaration" }
];

const SWIFT_PROLOGUE: ProloguePattern[] = [
  { regex: /^import\s+[A-Za-z_]\w*/, description: "a new import declaration" }
];

const C_FAMILY_PROLOGUE: ProloguePattern[] = [
  { regex: /^#\s*(?:include|import)\b/, description: "a new include/import directive" },
  { regex: /^#\s*pragma\s+once\b/, description: "a pragma-once directive" }
];

const CSHARP_PROLOGUE: ProloguePattern[] = [
  { regex: /^using\s+[\w.]+/, description: "a new using declaration" },
  { regex: /^namespace\s+[\w.]+/, description: "a namespace declaration" }
];

const STYLESHEET_PROLOGUE: ProloguePattern[] = [
  { regex: /^@charset\b/, description: "a charset directive" },
  { regex: /^@import\b/, description: "an import directive" },
  { regex: /^@namespace\b/, description: "a namespace directive" }
];

const HTML_PROLOGUE: ProloguePattern[] = [
  { regex: /^<!doctype\b/i, description: "a document doctype" },
  { regex: /^<html\b/i, description: "a document root" },
  { regex: /^<head\b/i, description: "a head section" },
  { regex: /^<body\b/i, description: "a body section" }
];

const SVG_PROLOGUE: ProloguePattern[] = [
  { regex: /^<\?xml\b/i, description: "an XML declaration" },
  { regex: /^<svg\b/i, description: "an SVG document root" }
];

const SHEBANG_PROLOGUE: ProloguePattern[] = [
  { regex: /^#!/, description: "a shebang", columnZeroOnly: true }
];

const YAML_PROLOGUE: ProloguePattern[] = [
  { regex: /^---\s*$/, description: "a YAML document marker", columnZeroOnly: true }
];

const PROLOGUE_BY_EXTENSION = new Map<string, ProloguePattern[]>([
  [".py", PYTHON_PROLOGUE],
  [".pyw", PYTHON_PROLOGUE],
  [".rb", RUBY_PROLOGUE],
  [".php", PHP_PROLOGUE],
  [".go", GO_PROLOGUE],
  [".java", JVM_PROLOGUE],
  [".kt", JVM_PROLOGUE],
  [".kts", JVM_PROLOGUE],
  [".scala", JVM_PROLOGUE],
  [".swift", SWIFT_PROLOGUE],
  [".c", C_FAMILY_PROLOGUE],
  [".cc", C_FAMILY_PROLOGUE],
  [".cpp", C_FAMILY_PROLOGUE],
  [".cxx", C_FAMILY_PROLOGUE],
  [".m", C_FAMILY_PROLOGUE],
  [".mm", C_FAMILY_PROLOGUE],
  [".h", C_FAMILY_PROLOGUE],
  [".hh", C_FAMILY_PROLOGUE],
  [".hpp", C_FAMILY_PROLOGUE],
  [".cs", CSHARP_PROLOGUE],
  [".css", STYLESHEET_PROLOGUE],
  [".scss", STYLESHEET_PROLOGUE],
  [".sass", STYLESHEET_PROLOGUE],
  [".less", STYLESHEET_PROLOGUE],
  [".html", HTML_PROLOGUE],
  [".htm", HTML_PROLOGUE],
  [".xhtml", HTML_PROLOGUE],
  [".svg", SVG_PROLOGUE],
  [".sh", SHEBANG_PROLOGUE],
  [".bash", SHEBANG_PROLOGUE],
  [".zsh", SHEBANG_PROLOGUE],
  [".fish", SHEBANG_PROLOGUE],
  [".yaml", YAML_PROLOGUE],
  [".yml", YAML_PROLOGUE]
]);

export function appendProloguePatterns(relativePath: string): ProloguePattern[] {
  if (TS_JS_RE.test(relativePath)) return MODULE_SCRIPT_PROLOGUE;
  if (path.basename(relativePath).toLowerCase() === "dockerfile") return SHEBANG_PROLOGUE;
  return PROLOGUE_BY_EXTENSION.get(path.extname(relativePath).toLowerCase()) ?? [];
}
