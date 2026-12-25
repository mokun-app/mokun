import type { EcosystemConsistencyFinding } from "./types.js";
import { ecosystemGoPackageExists } from "./path-index.js";
import { stripComments } from "../../utils/source-lexer.js";

function parseGoImports(content: string): string[] {
  const imports: string[] = [];
  const withoutComments = stripComments(content, "main.go");
  const blockMatch = withoutComments.match(/import\s*\(([\s\S]*?)\)/);
  if (blockMatch) {
    for (const match of (blockMatch[1] ?? "").matchAll(/"([^"]+)"/g)) {
      if (match[1]) imports.push(match[1]);
    }
  }
  for (const match of withoutComments.matchAll(/import\s+"([^"]+)"/g)) {
    if (match[1]) imports.push(match[1]);
  }
  return imports;
}

function isGoStdlib(importPath: string): boolean {
  if (!importPath.includes("/")) return true;
  if (importPath.startsWith("golang.org/")) return true;
  return false;
}

/** Check local Go import paths exist under the module root. */
export function analyzeGoConsistency(
  relPath: string,
  content: string,
  moduleRoot: string | null,
  existingPaths: Set<string>,
  workspaceRoot?: string
): EcosystemConsistencyFinding[] {
  if (!/\.go$/i.test(relPath) || !moduleRoot) return [];
  const findings: EcosystemConsistencyFinding[] = [];

  for (const importPath of parseGoImports(content)) {
    if (isGoStdlib(importPath)) continue;
    if (!moduleRoot || !importPath.startsWith(moduleRoot)) continue;
    const rel = importPath.slice(moduleRoot.length).replace(/^\//, "");
    const dir = rel.split("/").filter(Boolean).join("/");
    if (dir && !ecosystemGoPackageExists(dir, existingPaths, workspaceRoot)) {
      findings.push({
        severity: "error",
        file: relPath,
        message: `Local import \`${importPath}\` has no matching package directory in the workspace`
      });
    }
  }

  return findings;
}

export function parseGoModulePath(goModContent: string): string | null {
  const match = goModContent.match(/^\s*module\s+(\S+)/m);
  return match?.[1] ?? null;
}
