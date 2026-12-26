/**
 * What a JS/TS module declares, exports and imports by name, and where a
 * relative import specifier leads.
 */

import { stripComments } from "../../utils/source-lexer.js";
import { relativeImportCandidates } from "../reference-coherence.js";

export interface ModuleInfo {
  path: string;
  content: string;
  exports: Set<string>;
  declarations: Set<string>;
}

export function extractModuleInfo(relPath: string, content: string): ModuleInfo {
  const stripped = stripComments(content);
  const exports = new Set<string>();
  const declarations = new Set<string>();

  for (const match of stripped.matchAll(
    /\b(export\s+)?(?:async\s+)?(?:function|class|interface|type|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g
  )) {
    const name = match[2];
    if (!name) continue;
    declarations.add(name);
    if (match[1]) exports.add(name);
  }

  for (const match of stripped.matchAll(
    /\b(export\s+)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g
  )) {
    const name = match[2];
    if (!name) continue;
    declarations.add(name);
    if (match[1]) exports.add(name);
  }

  for (const match of stripped.matchAll(/\bexport\s*\{([^}]+)\}/g)) {
    const list = match[1] ?? "";
    for (const part of list.split(",")) {
      const cleaned = part.trim().replace(/^type\s+/i, "");
      if (!cleaned) continue;
      const aliasTarget = cleaned
        .split(/\s+as\s+/i)
        .pop()
        ?.trim();
      if (aliasTarget && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(aliasTarget)) {
        exports.add(aliasTarget);
      }
    }
  }

  if (/\bexport\s+default\b/.test(stripped)) exports.add("default");
  return { path: relPath, content, exports, declarations };
}

export function resolveRelativeImport(
  importer: string,
  specifier: string,
  modulePaths: Set<string>
): string | null {
  if (!specifier.startsWith(".")) return null;
  const candidates = relativeImportCandidates(importer, specifier);
  return candidates.find((candidate) => modulePaths.has(candidate)) ?? null;
}

export function parseNamedImports(content: string): Array<{ names: string[]; specifier: string }> {
  const imports: Array<{ names: string[]; specifier: string }> = [];
  const stripped = stripComments(content);
  for (const match of stripped.matchAll(
    /(?:^|[\r\n])\s*import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+["']([^"']+)["']/g
  )) {
    const rawNames = match[1] ?? "";
    const specifier = match[2] ?? "";
    const names = rawNames
      .split(",")
      .map(
        (part) =>
          part
            .trim()
            .split(/\s+as\s+/i)[0]
            ?.trim() ?? ""
      )
      .filter((name) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name));
    imports.push({ names, specifier });
  }
  return imports;
}
